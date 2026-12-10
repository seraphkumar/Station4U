// The Station as an MCP server, so Claude (the Claude app, Claude Code, a
// routine) can read the numbers and save records itself.
//
// Address: https://<your worker address>/mcp, also /api/station/mcp. Locally
// http://localhost:8787/mcp.
//
// Who gets in: the normal MCP login (OAuth 2.1 with PKCE). The Claude app
// finds the login details at /.well-known/oauth-authorization-server,
// registers itself (/register), and sends the owner to /authorize, which sits
// behind the Station's own login (auth.ts); a small page asks them to allow
// it, and the app swaps the code it gets for a token at /token. Tokens are
// signed with MCP_SECRET and kept nowhere: changing the secret logs every app
// out. A client with no login flow sends MCP_TOKEN as a plain Bearer header
// instead (`claude mcp add --transport http ... --header`).
//
// The protocol: Streamable HTTP, stateless. Each POST carries one JSON-RPC
// message (or a list of them) and gets its answer as JSON; there is no
// server-to-client stream, so GET answers 405.

import { allDocs, allowed, flatPosts, linkCards, merge, PLAT_KEY, POST_COLUMNS } from './station';
import { growth, type GCard, type GVideo } from './growth';
import { coverResponse, sources, type SocialPost } from './social';
import { loginRedirect, tokenOk } from './auth';
import { seriesIn, seriesKeyOf, seriesOf, SERIES_LIMITS, type Series } from './series';
import { boardIn, boardOf, cardIn, cardOf, inStage, orderAt, COLORS, LIMITS, type Board, type Card } from './board';

const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const VERSION = '1.4.0';
const CODE_TTL = 120; // seconds a login code is good for (PKCE makes a stolen one useless)
const CONSENT_TTL = 600;
const ACCESS_TTL = 30 * 86400;
const REFRESH_TTL = 365 * 86400;
const MAX_BODY = 10_000_000; // a base64 photo for add_photo
const NAME = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;

const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};
const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...HEADERS, ...extra } });
const isLocal = (url: URL) => url.hostname === 'localhost' || url.hostname === '127.0.0.1';
const stationOrigin = (url: URL) => url.origin;
const resourceOf = (url: URL) => `${url.origin}/api/station/mcp`;

/* ---------- entry points ---------- */

// /.well-known/oauth-authorization-server and /.well-known/oauth-protected-resource
// (plain, or with the MCP path after them), on every host.
export function wellKnown(url: URL): Response | null {
  const p = url.pathname;
  if (/^\/\.well-known\/oauth-authorization-server(\/api\/station\/mcp)?\/?$/.test(p)) {
    return json(200, {
      issuer: url.origin,
      authorization_endpoint: `${stationOrigin(url)}/api/station/mcp/authorize`,
      token_endpoint: `${url.origin}/api/station/mcp/token`,
      registration_endpoint: `${url.origin}/api/station/mcp/register`,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
      scopes_supported: ['station'],
    }, { 'Access-Control-Allow-Origin': '*' });
  }
  if (/^\/\.well-known\/oauth-protected-resource(\/api\/station\/mcp)?\/?$/.test(p)) {
    return json(200, { resource: resourceOf(url), authorization_servers: [url.origin], bearer_methods_supported: ['header'], scopes_supported: ['station'] }, { 'Access-Control-Allow-Origin': '*' });
  }
  return null;
}

// /api/station/mcp and what hangs under it. `sub` is the part after /mcp.
export async function handleMcp(request: Request, env: Env, url: URL, sub: string): Promise<Response> {
  if (!env.MCP_SECRET) return json(503, { error: 'not_configured' });
  if (sub === '/register') return register(request, env, url);
  if (sub === '/authorize') return authorize(request, env, url);
  if (sub === '/token') return token(request, env, url);
  if (sub === '' || sub === '/') return rpc(request, env, url);
  return json(404, { error: 'not_found' });
}

/* ---------- signed tokens ---------- */

type Claims = Record<string, unknown> & { t: string; exp?: number };
const enc = (s: string | Uint8Array) => (typeof s === 'string' ? new TextEncoder().encode(s) : s);
const b64u = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', enc(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function sign(env: Env, claims: Claims): Promise<string> {
  const body = b64u(enc(JSON.stringify(claims)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(env.MCP_SECRET!), enc(body)));
  return `${body}.${b64u(sig)}`;
}
async function verify(env: Env, tok: string | null | undefined, type: string): Promise<Claims | null> {
  if (!tok || !env.MCP_SECRET) return null;
  const [body, sig] = tok.split('.');
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(env.MCP_SECRET), unb64u(sig), enc(body));
    if (!ok) return null;
    const c = JSON.parse(new TextDecoder().decode(unb64u(body))) as Claims;
    if (c.t !== type) return null;
    if (c.exp != null && c.exp * 1000 < Date.now()) return null;
    return c;
  } catch {
    return null;
  }
}
const sha256b64u = async (s: string) => b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', enc(s))));
const now = () => Math.floor(Date.now() / 1000);

/* ---------- OAuth: register, authorize, token ---------- */

// The answer's client_id carries that, signed, so nothing needs storing.
async function register(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'method' });
  const body = (await readJson(request)) as { redirect_uris?: unknown; client_name?: unknown } | null;
  const uris = Array.isArray(body?.redirect_uris) ? body!.redirect_uris.filter((u): u is string => typeof u === 'string' && okRedirect(u, url)).slice(0, 10) : [];
  if (!uris.length) return json(400, { error: 'invalid_redirect_uri', error_description: 'redirect_uris must be https (or http://localhost) addresses' });
  const name = typeof body?.client_name === 'string' ? body.client_name.slice(0, 80) : 'An app';
  return json(201, {
    client_id: await sign(env, { t: 'client', n: name, ru: uris }), // the registration itself, signed
    client_name: name,
    redirect_uris: uris,
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
  });
}
function okRedirect(u: string, here: URL): boolean {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' || ((x.hostname === 'localhost' || x.hostname === '127.0.0.1') && (x.protocol === 'http:' || isLocal(here)));
  } catch {
    return false;
  }
}

// GET shows the question, POST (the Allow button) sends the app its code.
async function authorize(request: Request, env: Env, url: URL): Promise<Response> {
  if (!(await allowed(request, env, url))) {
    // Not signed in yet: the Station's login first, then back here with the same question.
    if (request.method === 'GET') return loginRedirect(url);
    return new Response('Not available.', { status: 403, headers: { 'Content-Type': 'text/plain', ...HEADERS } });
  }
  const q = request.method === 'POST' ? new URLSearchParams(await request.text()) : url.searchParams;
  const get = (k: string) => (q.get(k) ?? '').slice(0, 2000);
  const client = await verify(env, get('client_id'), 'client');
  const ru = get('redirect_uri');
  if (!client || !(client.ru as string[]).includes(ru)) return page(400, 'This app is not registered, or its return address is wrong.');
  const back = (params: Record<string, string>) => Response.redirect(`${ru}${ru.includes('?') ? '&' : '?'}${new URLSearchParams(params)}`, 302);
  const state = get('state');
  if (get('response_type') !== 'code') return back({ error: 'unsupported_response_type', state });
  if (get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(get('code_challenge'))) return back({ error: 'invalid_request', error_description: 'PKCE S256 required', state });
  const name = String(client.n ?? 'An app');
  const bound = await sha256b64u([get('client_id'), ru, get('code_challenge'), state, get('resource')].join('\n'));

  if (request.method === 'GET') {
    const consent = await sign(env, { t: 'consent', b: bound, exp: now() + CONSENT_TTL });
    const hidden = ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'resource', 'scope']
      .map((k) => `<input type="hidden" name="${k}" value="${escapeHtml(get(k))}">`)
      .join('');
    return page(200, `<p><b>${escapeHtml(name)}</b> wants to use your Station: read the posts and numbers, and save ideas, skip rates and notes.</p>
<p class="muted">It will send you back to ${escapeHtml(new URL(ru).host)}.</p>
<form method="post">${hidden}<input type="hidden" name="consent" value="${consent}"><button type="submit">Allow</button> <a href="${escapeHtml(`${ru}${ru.includes('?') ? '&' : '?'}${new URLSearchParams({ error: 'access_denied', state })}`)}">Don't allow</a></form>`);
  }
  if (request.method !== 'POST') return json(405, { error: 'method' });
  const consent = await verify(env, get('consent'), 'consent');
  if (!consent || consent.b !== bound) return page(400, 'That page is too old. Start the login again from the app.');
  const code = await sign(env, { t: 'code', cid: get('client_id'), ru, cc: get('code_challenge'), res: get('resource'), exp: now() + CODE_TTL });
  return back({ code, state });
}

// The app swaps its code (plus the PKCE verifier) for tokens, and later a
// refresh token for new ones.
async function token(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'method' });
  const q = new URLSearchParams(await request.text());
  const get = (k: string) => (q.get(k) ?? '').slice(0, 4000);
  const bad = (error: string, description?: string) => json(400, { error, error_description: description });
  const grant = get('grant_type');
  let cid: string;
  if (grant === 'authorization_code') {
    const c = await verify(env, get('code'), 'code');
    if (!c) return bad('invalid_grant', 'code expired or unknown');
    if (get('client_id') && get('client_id') !== c.cid) return bad('invalid_grant', 'client mismatch');
    if (get('redirect_uri') && get('redirect_uri') !== c.ru) return bad('invalid_grant', 'redirect_uri mismatch');
    if (!get('code_verifier') || (await sha256b64u(get('code_verifier'))) !== c.cc) return bad('invalid_grant', 'PKCE verifier does not match');
    cid = String(c.cid);
  } else if (grant === 'refresh_token') {
    const r = await verify(env, get('refresh_token'), 'refresh');
    if (!r) return bad('invalid_grant', 'refresh token expired or unknown');
    if (get('client_id') && get('client_id') !== r.cid) return bad('invalid_grant', 'client mismatch');
    cid = String(r.cid);
  } else return bad('unsupported_grant_type');
  const client = await verify(env, cid, 'client');
  if (!client) return bad('invalid_client');
  const t = now();
  return json(200, {
    access_token: await sign(env, { t: 'access', cid, aud: resourceOf(url), exp: t + ACCESS_TTL }),
    token_type: 'Bearer',
    expires_in: ACCESS_TTL,
    refresh_token: await sign(env, { t: 'refresh', cid, exp: t + REFRESH_TTL }),
    scope: 'station',
  });
}

async function bearerOk(request: Request, env: Env): Promise<boolean> {
  const given = request.headers.get('Authorization')?.replace(/^Bearer /i, '') ?? '';
  if (!given) return false;
  if (env.MCP_TOKEN && sameString(given, env.MCP_TOKEN)) return true;
  if (await verify(env, given, 'access')) return true;
  return tokenOk(request, env);
}
function sameString(a: string, b: string): boolean {
  const x = enc(a), y = enc(b);
  return x.byteLength === y.byteLength && crypto.subtle.timingSafeEqual(x, y);
}

/* ---------- the MCP endpoint ---------- */

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

async function rpc(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method === 'GET' || request.method === 'DELETE') return json(405, { error: 'method', detail: 'This server answers POST only (no server stream).' }, { Allow: 'POST' });
  if (request.method !== 'POST') return json(405, { error: 'method' }, { Allow: 'POST' });
  if (!(await bearerOk(request, env))) {
    return json(401, { error: 'unauthorized' }, { 'WWW-Authenticate': `Bearer resource_metadata="${url.origin}/.well-known/oauth-protected-resource/api/station/mcp"` });
  }
  const text = await request.text();
  if (text.length > MAX_BODY) return json(413, { error: 'too_large' });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  }
  const msgs = (Array.isArray(body) ? body : [body]) as Rpc[];
  const answers: unknown[] = [];
  for (const m of msgs) {
    if (!m || typeof m !== 'object' || typeof m.method !== 'string') {
      answers.push({ jsonrpc: '2.0', id: (m && m.id) ?? null, error: { code: -32600, message: 'Invalid request' } });
      continue;
    }
    if (m.id === undefined) continue; // a notification: nothing to say back
    try {
      answers.push({ jsonrpc: '2.0', id: m.id, result: await handle(m.method, m.params ?? {}, env) });
    } catch (e) {
      const err = e as RpcError;
      answers.push({ jsonrpc: '2.0', id: m.id, error: { code: err.code ?? -32603, message: String(err.message || err).slice(0, 500) } });
    }
  }
  if (!answers.length) return new Response(null, { status: 202, headers: HEADERS });
  // The server keeps no state between calls, so any session id is fine. One is
  // handed out on initialize for clients that expect one, and echoed after.
  const session = msgs.some((m) => m.method === 'initialize') ? crypto.randomUUID() : request.headers.get('Mcp-Session-Id');
  return json(200, Array.isArray(body) ? answers : answers[0], session ? { 'Mcp-Session-Id': session } : {});
}

class RpcError extends Error {
  constructor(public code: number, message: string) {
    super(message);
  }
}

const INSTRUCTIONS = `This Station holds its owner's short-video numbers: their TikTok, Instagram and YouTube Shorts posts (the same video often goes up on each), follower counts, and the hooks they plan to post.
Where the numbers come from: each app is either connected through its official API (pulled every hour) or typed by the owner into a Google Sheet the Station reads every hour (overview says which under sources). Sheet numbers are only as fresh as the owner's last edit of the Sheet; say so when it matters.
Dates and times are in the Station's time zone (Pacific unless the owner changed TIME_ZONE). "skipRate" is the share of viewers gone by 0:03 (lower is better; under 40 is good). Through the API, Instagram's is pulled and YouTube's is worked out from the watch curve two or three days after posting; those can't be typed over. TikTok's API has none, so it is typed by hand (update_post). For an app read from the Sheet every number comes from the Sheet, and one typed with update_post or on the page wins over the Sheet's until it is cleared. A post's hook is the text on screen in its first seconds: the pull reads it off the cover when it can (hookFrom "read"), else the caption's first line stands in (hookFrom "caption"); read those off the cover with post_cover and type them with update_post. Anything typed with update_post wins. Series are the owner's own names for the kinds of video they post (overview lists them, set_series changes the list, update_post puts a post in one); a post has no series until one is picked. Posts are per platform; pair a TikTok, Instagram and YouTube post by hook or posting time to treat them as one video. Numbers never prove that one thing caused another: a handful of posts is a hint, not a finding.
The CMS tab is a board, like a kanban: stages in columns (Hook/Ideas, Greenlit Concepts, Scripts Written, Pre-Production, Production, Editing, Complete, Posted, unless the owner changed them) and one card per video idea. A card has a title, an emoji, a status (its stage), a priority, a posting date, notes, an assets folder link, an example link, the hook, the script, pre-production notes, the caption and the first two comments. Everything on the tab can be read and changed here: get_board, get_card, add_card, update_card (also moves a card between stages), delete_card, and set_board for the board's title, emoji and stages. The cards are the owner's plans: add and fill in freely when asked, but before rewriting words they wrote, show the old and the new and save on their yes. Delete a card or remove a stage only when they ask for that. A card in Posted links itself to its post (the card's \`post\`) once a post's caption or hook holds the card's hook; list_posts and get_post give each post's \`card\`, and update_card can set \`post\` by hand. The tool growth gives the Growth tab's numbers: this 30 days against the 30 before, the top posts with their scripts, and what changed per series.
Never invent a number. If a field is null, it is unknown.`;

async function handle(method: string, params: Record<string, unknown>, env: Env): Promise<unknown> {
  switch (method) {
    case 'initialize': {
      const asked = String(params.protocolVersion ?? '');
      return { protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'station', title: env.STATION_NAME || 'Station', version: VERSION }, instructions: INSTRUCTIONS };
    }
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: KIT_TOOLS.map(({ name, title, description, inputSchema, readOnly, destructive }) => ({ name, title, description: `${readOnly ? 'READ' : 'WRITE'}: ${description}`, inputSchema, annotations: { readOnlyHint: readOnly, destructiveHint: !!destructive, openWorldHint: false } })) };
    case 'tools/call': {
      const name = String(params.name ?? '');
      const tool = KIT_TOOLS.find((t) => t.name === name);
      if (!tool) throw new RpcError(-32602, `Unknown tool: ${name}`);
      const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Record<string, unknown>;
      try {
        const { _image, ...result } = await tool.run(args, env);
        const text = { type: 'text', text: JSON.stringify(result, null, 1) };
        // A tool may hand back a picture (post_cover) next to its text.
        const img = _image as { data: string; mimeType: string } | undefined;
        return { content: img ? [{ type: 'image', ...img }, text] : [text], structuredContent: result, isError: false };
      } catch (e) {
        return { content: [{ type: 'text', text: String((e as Error).message || e) }], isError: true };
      }
    }
    case 'resources/list':
      return { resources: [] };
    case 'prompts/list':
      return { prompts: [] };
    default:
      throw new RpcError(-32601, `Method not found: ${method}`);
  }
}

/* ---------- tools ---------- */

type Tool = {
  name: string;
  title: string;
  description: string;
  readOnly: boolean;
  inputSchema: Record<string, unknown>;
  run: (args: Record<string, unknown>, env: Env) => Promise<Record<string, unknown>>;
  destructive?: boolean; // deletes something for good
};
type Rec = Record<string, unknown>;

const str = (v: unknown, max = 500) => (v == null ? '' : String(v).slice(0, max));
const int = (v: unknown, dflt: number, max: number) => Math.max(1, Math.min(max, Number.isFinite(Number(v)) && v !== '' && v != null ? Math.floor(Number(v)) : dflt));
const pacificDate = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// A post the way the Station shows it: the pulled numbers with its record
// (skip rate, series, song, notes) on top. Keys follow POST_COLUMNS.
const POST_KEYS = ['platform', 'postId', 'date', 'time', 'url', 'series', 'hook', 'song', 'variant', 'views', 'likes', 'comments', 'shares', 'saves', 'ret3', 'ret5', 'watchedFull', 'avgWatch', 'fromForYou', 'newFollowers', 'length', 'lifetimeTotals', 'notes', 'museNotes', 'pulledAt', 'recordUpdated', 'skipFrom', 'engagedViews', 'avgPctWatched', 'subscribersLost', 'part', 'partStart', 'partEnd', 'hit'] as const;
async function posts(env: Env): Promise<Rec[]> {
  const [collections, pulled] = await Promise.all([
    allDocs(env),
    env.DB.prepare('SELECT provider, post_id, data, fetched_at FROM station_social').all<{ provider: string; post_id: string; data: string; fetched_at: string }>(),
  ]);
  const social = pulled.results.map((r) => ({ provider: r.provider, fetchedAt: r.fetched_at, ...(JSON.parse(r.data) as SocialPost) }));
  const typed = new Set((collections.poststats ?? []).filter((r) => String(r.hook ?? '').trim()).map((r) => String(r.id)));
  const read = new Set((collections.hookreads ?? []).filter((r) => String(r.text ?? '').trim()).map((r) => String(r.id)));
  return flatPosts(social, collections.poststats ?? [], collections.hookreads ?? [], seriesOf((collections.config ?? []).find((c) => c.id === 'series'))).map((row) => {
    const o: Rec = {};
    POST_COLUMNS.forEach((_, i) => (o[POST_KEYS[i]] = row[i] === '' ? null : row[i]));
    o.platform = o.platform === 'TikTok' ? 'tiktok' : o.platform === 'YouTube' ? 'youtube' : 'instagram';
    o.skipRate = typeof o.ret3 === 'number' ? Math.round((100 - o.ret3) * 10) / 10 : null;
    o.savedCopy = o.pulledAt == null;
    // The kit has no songs or song parts.
    for (const k of ['song', 'part', 'partStart', 'partEnd', 'hit', 'museNotes']) delete o[k];
    const key = `${PLAT_KEY[String(o.platform)]}:${o.postId}`;
    o.hookFrom = typed.has(key) ? 'typed' : read.has(key) ? 'read' : o.hook ? 'caption' : null;
    return o;
  });
}

// The other apps' copies of a post's video, paired the way the Posts tab pairs them (pairPosts
// in app.js): the same hook within 3 days, else posted within an hour. One copy per app.
const hookKey = (h: unknown) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const postMs = (p: Rec) => {
  const day = Date.parse(`${p.date}T00:00:00Z`);
  const m = /^(\d{1,2}):(\d{2})\s*([AP]M)$/i.exec(String(p.time ?? ''));
  if (!Number.isFinite(day)) return null;
  return m ? day + (((Number(m[1]) % 12) + (m[3].toUpperCase() === 'PM' ? 12 : 0)) * 60 + Number(m[2])) * 60_000 : null;
};
function twinsOf(all: Rec[], post: Rec): Rec[] {
  const H = 3600_000, t = postMs(post), h = hookKey(post.hook), out: Rec[] = [];
  for (const plat of ['tiktok', 'instagram', 'youtube']) {
    if (plat === post.platform) continue;
    let best: Rec | null = null, bestRank = Infinity;
    for (const q of all) {
      if (q.platform !== plat) continue;
      const qt = postMs(q), gap = t != null && qt != null ? Math.abs(t - qt) : null;
      const dayGap = Math.abs(Date.parse(`${q.date}T00:00:00Z`) - Date.parse(`${post.date}T00:00:00Z`));
      const rank = h && h === hookKey(q.hook) && (gap ?? dayGap) <= 72 * H ? (gap ?? 0) : gap != null && gap <= H ? 1e12 + gap : Infinity;
      if (rank < bestRank) { best = q; bestRank = rank; }
    }
    if (best) out.push(best);
  }
  return out;
}
async function latestFollowers(env: Env): Promise<Rec> {
  const { results } = await env.DB.prepare("SELECT id, data FROM station_docs WHERE collection = 'followers' ORDER BY id DESC LIMIT 60").all<{ id: string; data: string }>();
  const out: Rec = { tiktok: null, instagram: null, youtube: null, spotify: null, spotifyPopularity: null };
  const dates: Rec = {};
  for (const r of results) {
    const d = JSON.parse(r.data) as Rec;
    for (const k of ['tiktok', 'instagram', 'youtube', 'spotify', 'spotifyPopularity']) if (out[k] == null && typeof d[k] === 'number') { out[k] = d[k]; dates[k] = d.date; }
  }
  return { ...out, asOf: dates };
}

async function saveDoc(env: Env, collection: string, id: string, data: Rec, patch: boolean): Promise<Rec> {
  if (!NAME.test(collection) || !NAME.test(id)) throw new Error('collection and id: letters, digits and _-.~:@+ only');
  let out = data;
  if (patch) {
    const row = await env.DB.prepare('SELECT data FROM station_docs WHERE collection = ? AND id = ?').bind(collection, id).first<{ data: string }>();
    out = row ? merge(JSON.parse(row.data) as Rec, data) : data;
  }
  delete out.id;
  await env.DB.prepare(
    `INSERT INTO station_docs (collection, id, data, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
  ).bind(collection, id, JSON.stringify(out), new Date().toISOString()).run();
  return { id, ...out };
}

const newId = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const TOOLS: Tool[] = [
  {
    name: 'overview',
    title: 'Overview',
    description: 'Where things stand today: post counts, the last pull, the latest follower counts, how many cards sit in each stage of the CMS board, the owner\'s series, and whether each app is connected through its API or read from the Google Sheet.',
    readOnly: true,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: async (_a, env) => {
      const [ps, fol, src, docs] = await Promise.all([posts(env), latestFollowers(env), sources(env), allDocs(env)]);
      const by = (plat: string) => ps.filter((p) => p.platform === plat);
      const pull = src.runs.find((r) => r.kind === 'social');
      const nudges = (docs.nudges ?? []).sort((a, b) => String(b.id).localeCompare(String(a.id))).slice(0, 10).map(({ at, kind, text }) => ({ at, kind, text }));
      return {
        today: pacificDate(),
        // what the hourly pull noticed lately: new posts, view tiers crossed, skip rates under 40%
        noticed: nudges,
        posts: { tiktok: by('tiktok').length, instagram: by('instagram').length, youtube: by('youtube').length, newest: ps[0]?.date ?? null, withSkipRate: ps.filter((p) => p.skipRate != null).length },
        lastPull: pull ? { at: pull.finishedAt ?? pull.startedAt, status: pull.status, detail: pull.detail } : null,
        followers: fol,
        board: await boardCounts(env),
        series: (await loadSeries(env)).map((x) => ({ key: x.key, name: x.name, emoji: x.emoji })),
        sources: { ...src.connections, sheet: { configured: src.sheet } },
      };
    },
  },
  {
    name: 'list_posts',
    title: 'List posts',
    description: 'Posts newest first, one row per platform, with the pulled numbers and the typed ones (skipRate, series, notes; null is unknown), and `card`: the CMS card the video was made from (id, title, hook, script), null when none is linked. Filter by platform, series, dates or a word in the hook.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        platform: { type: 'string', enum: ['tiktok', 'instagram', 'youtube', 'all'], description: 'Default all.' },
        series: { type: 'string', description: "One of the owner's series, by key or name (overview lists them), 'none' for posts with no series, or 'any'. Default any." },
        since: { type: 'string', description: 'YYYY-MM-DD, posts on or after this day (Pacific).' },
        until: { type: 'string', description: 'YYYY-MM-DD, posts on or before this day.' },
        search: { type: 'string', description: 'A word or phrase to find in the hook.' },
        limit: { type: 'integer', description: 'Default 40, at most 200.' },
      },
      additionalProperties: false,
    },
    run: async (a, env) => {
      const plat = str(a.platform) || 'all', ser = str(a.series) || 'any', q = str(a.search).toLowerCase();
      const since = DATE.test(str(a.since)) ? str(a.since) : '', until = DATE.test(str(a.until)) ? str(a.until) : '';
      const [all, list] = await Promise.all([posts(env), loadSeries(env)]);
      const want = ser === 'any' || ser === 'none' ? ser : seriesKeyOf(list, ser);
      if (!want) throw new Error(noSeries(list, ser));
      const rows = all.filter((p) =>
        (plat === 'all' || p.platform === plat) &&
        (want === 'any' || (want === 'none' ? !p.series : seriesKeyOf(list, p.series) === want)) &&
        (!since || String(p.date) >= since) && (!until || String(p.date) <= until) &&
        (!q || String(p.hook ?? '').toLowerCase().includes(q)),
      );
      return { total: rows.length, posts: await withCards(env, all, rows.slice(0, int(a.limit, 40, 200))) };
    },
  },
  {
    name: 'get_post',
    title: 'Get a post',
    description: 'One post by platform and post id, with everything the Station has on it (null is unknown), and `card`: the CMS card it was made from (id, title, hook, script), null when none is linked.',
    readOnly: true,
    inputSchema: { type: 'object', properties: { platform: { type: 'string', enum: ['tiktok', 'instagram', 'youtube'] }, postId: { type: 'string' } }, required: ['platform', 'postId'], additionalProperties: false },
    run: async (a, env) => {
      const all = await posts(env);
      const p = all.find((x) => x.platform === str(a.platform) && String(x.postId) === str(a.postId));
      if (!p) throw new Error('No such post');
      return (await withCards(env, all, [p]))[0];
    },
  },
  {
    name: 'growth',
    title: 'Growth',
    description: "The Growth tab's numbers: the last 30 days against the 30 before (posts made, median views, median skip rate where lower is better, median shares per 100 views; a side with no number stays null), the top 5 videos of the last 30 days by views and by shares per 100 views, each with the CMS card it was made from (hook and script) or null, and per series the median views this period and last (only series with 3 or more videos on both sides). A video is counted once across its apps; YouTube's skip rate is left out. Small samples are hints, not proof: never say one thing caused another.",
    readOnly: true,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: async (_a, env) => {
      const [all, { cards }] = await Promise.all([posts(env), loadBoard(env)]);
      const g = growth(videosOf(all, cards), pacificDate());
      // The chart's points stay on the page; the median line's last value is enough here.
      const { points, median, ...rest } = g;
      return { ...rest, runningMedianViews: median.at(-1)?.views ?? null };
    },
  },
  {
    name: 'post_cover',
    title: "A post's cover",
    description: "The post's cover picture, to read the hook (the text on screen) off it and save it with update_post. Use it for every post whose hookFrom is \"caption\" (the pull reads the others by itself) or whose read hook looks wrong. Every copy of a video carries the same text, so one cover per video is enough.",
    readOnly: true,
    inputSchema: { type: 'object', properties: { platform: { type: 'string', enum: ['tiktok', 'instagram', 'youtube'] }, postId: { type: 'string' } }, required: ['platform', 'postId'], additionalProperties: false },
    run: async (a, env) => {
      const platform = str(a.platform), postId = str(a.postId, 200);
      if (!['tiktok', 'instagram', 'youtube'].includes(platform)) throw new Error('platform must be tiktok, instagram or youtube');
      const res = await coverResponse(env, platform, postId);
      if (!res.ok) throw new Error('No cover saved for this post (covers come with the pulls; none exist locally).');
      const bytes = new Uint8Array(await res.arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const mimeType = res.headers.get('Content-Type') || 'image/jpeg';
      return { platform, postId, mimeType, bytes: bytes.length, _image: { data: btoa(bin), mimeType } };
    },
  },
  {
    name: 'update_post',
    title: 'Update a post',
    description: "Save typed numbers, the hook, the series or notes on a post (its poststats record). Only the fields given change. skipRate is the share gone by 0:03 (0 to 100). series is one of the owner's series, by key or name (overview lists them; set_series changes the list); '' clears it. A series is written onto every app's copy of the video (twins in the answer).",
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        platform: { type: 'string', enum: ['tiktok', 'instagram', 'youtube'] },
        postId: { type: 'string' },
        skipRate: { type: ['number', 'null'], description: 'Share gone by 0:03, 0 to 100. null clears it.' },
        series: { type: 'string', description: "A series key or name from the owner's list, or '' for none." },
        hook: { type: 'string', description: 'The text on screen, shown as the post\'s title, read off its cover (post_cover). Overrides the caption; "" goes back to it.' },
        variant: { type: 'string' },
        notes: { type: 'string' },
        ret5: { type: ['number', 'null'], description: "Percent still watching at 0:05, read off the app's retention graph. YouTube's is pulled from its curve when connected through the API. null clears it." },
        watchedFull: { type: ['number', 'null'], description: 'Percent who watched the whole video.' },
        avgWatch: { type: ['number', 'null'], description: 'Average watch time in seconds.' },
        fromForYou: { type: ['number', 'null'], description: 'Percent of views from For You.' },
        newFollowers: { type: ['integer', 'null'] },
      },
      required: ['platform', 'postId'],
      additionalProperties: false,
    },
    run: async (a, env) => {
      const plat = ({ tiktok: 'tt', instagram: 'ig', youtube: 'yt' } as Record<string, string>)[str(a.platform)] ?? '';
      const id = str(a.postId, 100);
      if (!plat || !id) throw new Error('platform and postId are required');
      const all = await posts(env);
      const post = all.find((x) => x.platform === str(a.platform) && String(x.postId) === id);
      const patch: Rec = { plat, postId: id, updatedAt: new Date().toISOString() };
      if (post?.date) patch.date = post.date;
      const num = (v: unknown) => (v === null ? null : Number.isFinite(Number(v)) ? Number(v) : undefined);
      // Through the API, Instagram's and YouTube's skip rates are pulled and can't be typed over.
      // A post read from the Google Sheet takes a typed one like any other number.
      if ('skipRate' in a && (plat === 'ig' || plat === 'yt')) {
        const row = await env.DB.prepare("SELECT json_extract(data, '$.from') AS src FROM station_social WHERE provider = ? AND post_id = ?").bind(str(a.platform), id).first<{ src: string | null }>();
        if (row?.src !== 'sheet') throw new Error(`The ${plat === 'ig' ? 'Instagram' : 'YouTube'} skip rate is pulled automatically and can't be typed over.`);
      }
      if ('skipRate' in a && plat === 'tt' && post?.length === 0) throw new Error('This TikTok is a photo post: it has no skip rate, so none can be typed.');
      if ('skipRate' in a) { const v = num(a.skipRate); if (v !== undefined) patch.r3 = v === null ? null : Math.round((100 - Math.min(100, Math.max(0, v))) * 100) / 100; }
      if ('series' in a) {
        const list = await loadSeries(env), k = seriesKeyOf(list, a.series);
        if (str(a.series).trim() && !k) throw new Error(noSeries(list, str(a.series)));
        patch.series = k;
      }
      for (const [k, key] of [['hook', 'hook'], ['variant', 'variant'], ['notes', 'notes']] as const) if (typeof a[k] === 'string') patch[key] = str(a[k], 4000);
      for (const [k, key] of [['ret5', 'ret5'], ['watchedFull', 'full'], ['avgWatch', 'avgWatch'], ['fromForYou', 'fyp'], ['newFollowers', 'follows']] as const) if (k in a) { const v = num(a[k]); if (v !== undefined) patch[key] = v; }
      const saved = await saveDoc(env, 'poststats', `${plat}:${id}`, patch, true);
      // A series belongs to the video, so every app's copy of it takes the same one (like the page does).
      const twins: string[] = [];
      if ('series' in patch && post) {
        for (const t of twinsOf(all, post)) {
          const tp = PLAT_KEY[String(t.platform)], tid = String(t.postId);
          await saveDoc(env, 'poststats', `${tp}:${tid}`, { plat: tp, postId: tid, ...(t.date ? { date: t.date } : {}), series: patch.series, updatedAt: patch.updatedAt }, true);
          twins.push(`${t.platform}:${tid}`);
        }
      }
      return { saved, ...('series' in patch ? { twins } : {}), skipRate: typeof saved.r3 === 'number' ? Math.round((100 - saved.r3) * 10) / 10 : null };
    },
  },
  {
    name: 'list_records',
    title: 'List records',
    description: 'Saved records of one kind, newest first: poststats (what was typed on each post, id <tt|ig|yt>:<post id>), followers (one per day), nudges (what the pull noticed), hookreads (hooks read off covers), cards (the CMS board; get_board reads it better), config (the board and the series list), or any collection you saved yourself with save_record.',
    readOnly: true,
    inputSchema: { type: 'object', properties: { collection: { type: 'string' }, limit: { type: 'integer', description: 'Default 50, at most 500.' } }, required: ['collection'], additionalProperties: false },
    run: async (a, env) => {
      const coll = str(a.collection, 200);
      if (!NAME.test(coll)) throw new Error('collection: letters, digits and _-.~:@+ only');
      const { results } = await env.DB.prepare('SELECT id, data, updated_at FROM station_docs WHERE collection = ? ORDER BY updated_at DESC LIMIT ?').bind(coll, int(a.limit, 50, 500)).all<{ id: string; data: string; updated_at: string }>();
      const records = results.map((r) => ({ id: r.id, ...(JSON.parse(r.data) as Rec), _updatedAt: r.updated_at }));
      return { collection: coll, records };
    },
  },
  {
    name: 'save_record',
    title: 'Save a record',
    description: "Write a record in a collection of your own (notes, a weekly summary, anything worth keeping between chats): by default the fields given are merged into what is there; replace: true overwrites the whole record. The Station's own collections are refused here because they have checked tools: update_post for a post, add_card and update_card for the board's cards, set_board and set_series for the board and the series list.",
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: { collection: { type: 'string' }, id: { type: 'string' }, data: { type: 'object', additionalProperties: true }, replace: { type: 'boolean', description: 'Default false (merge).' } },
      required: ['collection', 'id', 'data'],
      additionalProperties: false,
    },
    run: async (a, env) => {
      if (!a.data || typeof a.data !== 'object' || Array.isArray(a.data)) throw new Error('data must be an object');
      if (JSON.stringify(a.data).length > MAX_BODY) throw new Error('data too large');
      const coll = str(a.collection, 200);
      if (OWN_COLLECTIONS.has(coll)) throw new Error(`"${coll}" has its own tools (update_post, add_card, update_card, set_board, set_series); save_record is for collections of your own.`);
      return { saved: await saveDoc(env, coll, str(a.id, 200), a.data as Rec, a.replace !== true) };
    },
  },
];

/* ---------- the CMS board (board.ts): every part of the tab, through MCP ---------- */

async function loadBoard(env: Env): Promise<{ board: Board; cards: Card[] }> {
  // A Posted card whose post has arrived links itself first (station.ts linkCards).
  await linkCards(env, await allDocs(env));
  const { results } = await env.DB.prepare("SELECT collection, id, data FROM station_docs WHERE collection = 'cards' OR (collection = 'config' AND id = 'board')").all<{ collection: string; id: string; data: string }>();
  const cfg = results.find((r) => r.collection === 'config');
  const board = boardOf(cfg ? JSON.parse(cfg.data) : null);
  const cards = results.filter((r) => r.collection === 'cards').map((r) => cardOf({ ...(JSON.parse(r.data) as Rec), id: r.id }, board));
  return { board, cards };
}
async function boardCounts(env: Env): Promise<Rec> {
  const { board, cards } = await loadBoard(env);
  return { title: board.title, cards: cards.length, byStage: Object.fromEntries(board.stages.map((s) => [s.name, inStage(cards, s.key).length])) };
}
// A post's key the way cards and poststats write it (tt:<id>), and every key of its video's copies.
const postKey = (p: Rec) => `${PLAT_KEY[String(p.platform)]}:${p.postId}`;
const cardLine = (c: Card): GCard => ({ id: c.id ?? '', title: c.title, hook: c.hook, script: c.script });
// Each post with the CMS card it was made from (`card`: id, title, hook, script; null when none is linked).
// A card names one copy; the other apps' copies of the same video carry it too.
async function withCards(env: Env, all: Rec[], rows: Rec[]): Promise<Rec[]> {
  const { cards } = await loadBoard(env);
  const byPost = new Map(cards.filter((c) => c.post && c.post !== 'none').map((c) => [c.post, c]));
  if (!byPost.size) return rows.map((p) => ({ ...p, card: null }));
  return rows.map((p) => {
    const c = [p, ...twinsOf(all, p)].map((x) => byPost.get(postKey(x))).find(Boolean);
    return { ...p, card: c ? cardLine(c) : null };
  });
}
// The posts as videos for growth.ts: each post with its other apps' copies, counted once.
function videosOf(all: Rec[], cards: Card[]): GVideo[] {
  const byPost = new Map(cards.filter((c) => c.post && c.post !== 'none').map((c) => [c.post, c]));
  const used = new Set<Rec>(), out: GVideo[] = [];
  const order = ['tiktok', 'instagram', 'youtube'];
  for (const p of all) {
    if (used.has(p)) continue;
    const copies = [p, ...twinsOf(all, p).filter((q) => !used.has(q))].sort((a, b) => order.indexOf(String(a.platform)) - order.indexOf(String(b.platform)));
    copies.forEach((q) => used.add(q));
    const n = (v: unknown) => (typeof v === 'number' ? v : null);
    const card = copies.map((q) => byPost.get(postKey(q))).find(Boolean);
    out.push({
      key: postKey(copies[0]), date: String(copies[0].date ?? ''), hook: String(copies.map((q) => q.hook).find(Boolean) ?? ''),
      series: String(copies.map((q) => q.series).find(Boolean) ?? ''),
      copies: copies.map((q) => ({ plat: PLAT_KEY[String(q.platform)], views: n(q.views), skip: n(q.skipRate), shares: n(q.shares), likes: n(q.likes) })),
      card: card ? cardLine(card) : null,
    });
  }
  return out;
}
const cardBrief = (c: Card) => ({ id: c.id, title: c.title, emoji: c.emoji, status: c.status, priority: c.priority || null, posting: c.posting || null });
const CARD_FIELDS = {
  title: { type: 'string', description: `The card's name: what the video is, in a few words. Up to ${LIMITS.title} characters.` },
  emoji: { type: 'string', description: 'One emoji shown before the title. Empty for none.' },
  status: { type: 'string', description: 'The stage (column) the card sits in: a stage key or name from get_board. Changing it moves the card.' },
  priority: { type: 'string', enum: ['high', 'medium', 'low', ''], description: 'Empty for none.' },
  posting: { type: 'string', description: 'The day it is meant to go up, YYYY-MM-DD. Empty for none.' },
  notes: { type: 'string', description: 'The idea in a few sentences.' },
  assets: { type: 'string', description: 'A link to the folder holding the footage and files. Empty for none.' },
  example: { type: 'string', description: 'A link to a video to model it on. Empty for none.' },
  hook: { type: 'string', description: 'The words on screen or said in the first second.' },
  script: { type: 'string', description: 'The script. Line breaks are kept.' },
  preprod: { type: 'string', description: 'Pre-production notes and needs: props, people, places, shots.' },
  caption: { type: 'string', description: 'The caption to post with it.' },
  comments: { type: 'array', items: { type: 'string' }, maxItems: 2, description: 'The first two comments to post under it.' },
  post: { type: 'string', description: 'The post this card became: a post key, tt:<post id>, ig:<post id> or yt:<post id> (list_posts gives platform and postId; one copy is enough). "none" for no post. Empty lets a Posted card link itself to the post whose caption or hook holds its hook, which the Station does on its own.' },
  position: { type: 'string', enum: ['top', 'bottom'], description: "Where in its stage's column the card goes. Default: bottom for a new or moved card, unchanged otherwise." },
} as const;

async function loadSeries(env: Env): Promise<Series[]> {
  const row = await env.DB.prepare("SELECT data FROM station_docs WHERE collection = 'config' AND id = 'series'").first<{ data: string }>();
  return seriesOf(row ? JSON.parse(row.data) : null);
}
const noSeries = (list: Series[], asked: string) => `"${asked}" is not one of the owner's series. ${list.length ? `They are: ${list.map((x) => `${x.key} (${x.name})`).join(', ')}.` : 'They have none yet.'} set_series changes the list.`;

const SERIES_TOOLS: Tool[] = [
  {
    name: 'set_series',
    title: "Change the owner's series",
    description: `The owner's series: their own names for the kinds of video they post, shown as a tag on each post and a filter on the Posts tab. series is the whole list in the order to show, each {name, emoji, color, key}: keep a series' key (overview lists them) to keep its posts while renaming it; leave key out for a new one. Colors: ${COLORS.join(', ')}. A series left off the list is removed and its posts go back to no series, so say so to the owner first. Up to ${SERIES_LIMITS.count}. Put a post in a series with update_post. Answers the saved list.`,
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: { series: { type: 'array', maxItems: SERIES_LIMITS.count, items: { type: 'object', properties: { key: { type: 'string' }, name: { type: 'string' }, emoji: { type: 'string' }, color: { type: 'string', enum: [...COLORS] } }, required: ['name'], additionalProperties: false } } },
      required: ['series'],
      additionalProperties: false,
    },
    run: async (a, env) => {
      const now = await loadSeries(env);
      const got = seriesIn(now, a.series);
      if ('error' in got) throw new Error(got.error);
      const at = new Date().toISOString();
      await saveDoc(env, 'config', 'series', { list: got.list, updatedAt: at } as Rec, false);
      // Posts in a series that is gone go back to none.
      const gone = now.filter((x) => !got.list.some((y) => y.key === x.key)).map((x) => x.key);
      let cleared = 0;
      if (gone.length) {
        const { results } = await env.DB.prepare("SELECT id, data FROM station_docs WHERE collection = 'poststats'").all<{ id: string; data: string }>();
        for (const r of results) if (gone.includes(String((JSON.parse(r.data) as Rec).series ?? ''))) { await saveDoc(env, 'poststats', r.id, { series: '', updatedAt: at }, true); cleared++; }
      }
      return { saved: got.list, ...(cleared ? { cleared: `${cleared} post${cleared === 1 ? '' : 's'} went back to no series` } : {}) };
    },
  },
];

// Collections the Station's own tools write, with their rules; save_record leaves them alone.
const OWN_COLLECTIONS = new Set(['poststats', 'cards', 'config', 'hookreads', 'followers', 'nudges']);

const BOARD_TOOLS: Tool[] = [
  {
    name: 'get_board',
    title: 'Read the CMS board',
    description: "The CMS tab: the board's title and emoji, its stages (columns) in order with each one's key, name, color and card count, and the cards, top first within each stage. Cards come back short (id, title, emoji, status, priority, posting); pass full: true for every field, or use get_card for one. Filter with status.",
    readOnly: true,
    inputSchema: { type: 'object', properties: { status: { type: 'string', description: 'Only this stage (key or name).' }, full: { type: 'boolean', description: 'Every field of every card. Default false.' } }, additionalProperties: false },
    run: async (a, env) => {
      const { board, cards } = await loadBoard(env);
      let stages = board.stages;
      if (a.status != null && String(a.status).trim()) {
        const got = cardIn({ status: a.status }, board);
        if ('error' in got) throw new Error(got.error);
        stages = board.stages.filter((s) => s.key === got.fields.status);
      }
      return {
        title: board.title, emoji: board.emoji,
        stages: board.stages.map((s) => ({ ...s, cards: inStage(cards, s.key).length })),
        cards: stages.flatMap((s) => inStage(cards, s.key)).map((c) => (a.full === true ? c : cardBrief(c))),
      };
    },
  },
  {
    name: 'get_card',
    title: 'Read one card',
    description: 'Every field of one card on the CMS board, by its id (from get_board).',
    readOnly: true,
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
    run: async (a, env) => {
      const { cards } = await loadBoard(env);
      const c = cards.find((x) => x.id === str(a.id, 200));
      if (!c) throw new Error('No card with that id. get_board lists them.');
      return { card: c };
    },
  },
  {
    name: 'add_card',
    title: 'Add a card',
    description: 'A new card on the CMS board. title is required; every other field is optional and can be filled in later with update_card. Without a status it goes in the first stage. Answers the saved card.',
    readOnly: false,
    inputSchema: { type: 'object', properties: CARD_FIELDS, required: ['title'], additionalProperties: false },
    run: async (a, env) => {
      const { board, cards } = await loadBoard(env);
      const got = cardIn(a, board);
      if ('error' in got) throw new Error(got.error);
      if (!got.fields.title) throw new Error('A card needs a title.');
      const status = got.fields.status ?? board.stages[0].key;
      const sibs = inStage(cards, status);
      const at = new Date().toISOString();
      const card = cardOf({ ...got.fields, status, order: orderAt(sibs, a.position === 'top' ? 0 : sibs.length), createdAt: at, updatedAt: at }, board);
      const id = newId('k');
      await saveDoc(env, 'cards', id, { ...card } as Rec, false);
      return { saved: { ...card, id } };
    },
  },
  {
    name: 'update_card',
    title: 'Change a card',
    description: 'Change any part of a card on the CMS board by its id: only the fields given change. A new status moves it to that stage (to the bottom, or the top with position). comments replaces both comment lines. Before rewriting words the owner wrote (hook, script, caption), show them the old and the new and save on their yes. Answers the saved card.',
    readOnly: false,
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, ...CARD_FIELDS }, required: ['id'], additionalProperties: false },
    run: async (a, env) => {
      const { board, cards } = await loadBoard(env);
      const id = str(a.id, 200);
      const now = cards.find((x) => x.id === id);
      if (!now) throw new Error('No card with that id. get_board lists them.');
      const { id: _id, position, ...patch } = a;
      const got = cardIn(patch, board);
      if ('error' in got) throw new Error(got.error);
      const fields: Partial<Card> = { ...got.fields };
      const moved = fields.status != null && fields.status !== now.status;
      if (moved || position === 'top' || position === 'bottom') {
        const sibs = inStage(cards, fields.status ?? now.status).filter((c) => c.id !== id);
        fields.order = orderAt(sibs, position === 'top' ? 0 : sibs.length);
      }
      if (!Object.keys(fields).length) throw new Error('Nothing to change: give at least one field.');
      const saved = await saveDoc(env, 'cards', id, { ...fields, updatedAt: new Date().toISOString() } as Rec, true);
      return { saved: cardOf(saved, board) };
    },
  },
  {
    name: 'delete_card',
    title: 'Delete a card',
    description: 'Delete one card from the CMS board for good, by its id. Only when the owner asks for that card to be deleted; to set an idea aside, move it to another stage instead. Answers the card as it was, so it can be added back.',
    readOnly: false,
    destructive: true,
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
    run: async (a, env) => {
      const { cards } = await loadBoard(env);
      const c = cards.find((x) => x.id === str(a.id, 200));
      if (!c) throw new Error('No card with that id. get_board lists them.');
      await env.DB.prepare("DELETE FROM station_docs WHERE collection = 'cards' AND id = ?").bind(c.id).run();
      return { deleted: c };
    },
  },
  {
    name: 'set_board',
    title: 'Change the board itself',
    description: `Change the CMS board's title, emoji or stages (columns). stages is the whole list in the order to show, each {name, color, key}: keep a stage's key (from get_board) to keep its cards while renaming or reordering it; leave key out for a new stage. Colors: ${COLORS.join(', ')}. A stage left off the list is removed and its cards move to the first stage, so say so to the owner before removing one that holds cards. Up to ${LIMITS.stages} stages. Answers the saved board.`,
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        emoji: { type: 'string', description: 'Empty for none.' },
        stages: { type: 'array', minItems: 1, maxItems: LIMITS.stages, items: { type: 'object', properties: { key: { type: 'string' }, name: { type: 'string' }, color: { type: 'string', enum: [...COLORS] } }, required: ['name'], additionalProperties: false } },
      },
      additionalProperties: false,
    },
    run: async (a, env) => {
      const { board, cards } = await loadBoard(env);
      const got = boardIn(board, a);
      if ('error' in got) throw new Error(got.error);
      await saveDoc(env, 'config', 'board', { ...got.board, updatedAt: new Date().toISOString() } as Rec, false);
      // Cards whose stage is gone are written into the first stage, so they stay put from here on.
      const keys = new Set(got.board.stages.map((s) => s.key));
      const orphans = cards.filter((c) => !keys.has(c.status));
      let next = inStage(cards, got.board.stages[0].key).reduce((m, c) => Math.max(m, c.order), -1) + 1;
      for (const c of orphans) await saveDoc(env, 'cards', c.id!, { status: got.board.stages[0].key, order: next++, updatedAt: new Date().toISOString() }, true);
      return { saved: got.board, ...(orphans.length ? { moved: `${orphans.length} card${orphans.length === 1 ? '' : 's'} from removed stages moved to ${got.board.stages[0].name}` } : {}) };
    },
  },
];

const KIT_TOOLS = [...TOOLS, ...SERIES_TOOLS, ...BOARD_TOOLS];

/* ---------- small helpers ---------- */

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// The allow page: plain, Helvetica, no frills. Its policy names no
// form-action: browsers apply that to the redirect after the Allow button
// too, and that goes to the app (claude.ai), so with it the button did
// nothing. The consent token keeps the form safe from another site.
function page(status: number, body: string): Response {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Station</title>
<style>html{background:#1c1c1e;color:#f2f2f7;color-scheme:dark}body{font:15px/1.5 "Helvetica Neue",Helvetica,Arial,sans-serif;max-width:440px;margin:18vh auto;padding:0 20px}h1{font-size:22px;letter-spacing:-.018em;margin:0 0 18px}p{margin:0 0 12px}.muted{color:#98989d}form{margin-top:22px;display:flex;align-items:center;gap:18px}button{font:inherit;font-weight:500;background:#0a84ff;color:#fff;border:0;border-radius:999px;padding:9px 20px;cursor:pointer}a{color:#98989d}</style>
</head><body><h1>Station</h1>${body}</body></html>`;
  return new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', ...HEADERS, 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" },
  });
}
