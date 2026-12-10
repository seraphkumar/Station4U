// The Station: the page and its saved records (D1 table station_docs), plus
// the live tables it reads (posts pulled from TikTok, Instagram and YouTube, or
// read from a Google Sheet, sheet.ts).
//
// Who gets in: the Station's own password login (auth.ts), or Cloudflare
// Access when ACCESS_TEAM and ACCESS_AUD are set. The local preview skips the
// login (STATION_DEV=1 in .dev.vars, which a deploy never uploads).

import { connectCallback, connectStart, coverResponse, disconnect, logRun, pullAll, socialTab, sources, type Provider, type SocialPost } from './social';
import { handleMcp } from './mcp';
import { loginRedirect, signedIn, tokenOk } from './auth';
import { captionHook } from './post-meta';
import { seriesKeyOf, seriesOf, type Series } from './series';
import { boardOf, cardOf, matchCardPosts, type PostText } from './board';

// The Pull now button's gap (/pull below).
const PRESS_GAP_MS = 10 * 60_000;
// The collections the page reads (COLL and the config records in app.js); /export and the
// MCP tools carry everything.
const PAGE_COLLECTIONS = new Set(['cards', 'poststats', 'hookreads', 'config']);
const forPage = (all: Record<string, Record<string, unknown>[]>) => Object.fromEntries(Object.entries(all).filter(([k]) => PAGE_COLLECTIONS.has(k)));
const NAME = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;
const MAX_BODY = 1_000_000;

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'self'; object-src 'none'; frame-ancestors 'none'",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...HEADERS } });

// The page and its files, at /station on whatever address the Worker has. The built files
// live under /station in dist.
export async function handleStationPage(request: Request, env: Env, url: URL): Promise<Response> {
  if (!(await allowed(request, env, url))) return denied(url);
  // "Add to Home Screen" on the phone reads this.
  if (url.pathname === '/manifest.webmanifest' || url.pathname === '/station/manifest.webmanifest') {
    return new Response(JSON.stringify(manifest('/station', env.STATION_NAME || 'Station')), {
      headers: { 'Content-Type': 'application/manifest+json', ...HEADERS },
    });
  }
  const res = await env.ASSETS.fetch(request);
  let out = new Response(res.body, res);
  // The demo says so at the top of the page, with the way to get your own.
  if (env.DEMO === '1' && (res.headers.get('Content-Type') || '').includes('text/html')) {
    out = new HTMLRewriter().on('body', { element: (b) => { b.prepend(DEMO_BAR, { html: true }); } }).transform(out);
  }
  for (const [k, v] of Object.entries(HEADERS)) out.headers.set(k, v);
  // Built files have a hash in their name, so they can be kept; the page can't.
  if (url.pathname.startsWith('/station/assets/') && res.ok) out.headers.set('Cache-Control', 'private, max-age=31536000, immutable');
  return out;
}

const DEMO_BAR = '<div class="demo-bar" role="note">Demo with made-up numbers. Try anything: changes are open to everyone. <a href="https://github.com/seraphkumar/Station4U" target="_blank" rel="noopener">Get your own Station</a></div>';

const manifest = (start: string, name: string) => ({
  name,
  short_name: 'Station',
  start_url: start,
  scope: start,
  display: 'standalone',
  background_color: '#1c1c1e',
  theme_color: '#1c1c1e',
  icons: [
    { src: '/station/icon-180.png', sizes: '180x180', type: 'image/png' },
    { src: '/station/icon-512.png', sizes: '512x512', type: 'image/png' },
  ],
});

// A reply the page may already have: the body's hash goes out as an ETag, and
// a request that sends it back as If-None-Match gets 304 and no body. The
// page asks every minute, so most answers are "nothing changed".
async function fresh(request: Request, body: unknown): Promise<Response> {
  const text = JSON.stringify(body);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  const etag = `"${[...new Uint8Array(digest).slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')}"`;
  // Cloudflare's edge marks the tag weak (W/"...") when it compresses the answer, and the
  // page sends it back that way: compare without the mark, or no poll ever gets a 304.
  const sent = (request.headers.get('If-None-Match') ?? '').split(',').map((t) => t.trim().replace(/^W\//, ''));
  if (sent.includes(etag)) return new Response(null, { status: 304, headers: { ETag: etag, ...HEADERS } });
  return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json', ETag: etag, ...HEADERS } });
}

export async function handleStationApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/^\/api\/station/, '');
  // A broken % in the address would throw further down (decodeURIComponent) as a bare 500.
  try { decodeURIComponent(path); } catch { return json(400, { error: 'bad_path' }); }

  if (path === '/mcp' || path.startsWith('/mcp/')) return handleMcp(request, env, url, path.slice(4));

  // A read-only copy of everything, for a backup script: the optional STATS_TOKEN
  // secret as a Bearer header instead of the login.
  if (path === '/export') {
    if (request.method !== 'GET') return json(405, { error: 'method' });
    if (!(await tokenOk(request, env))) return json(401, { error: 'unauthorized' });
    return json(200, await exportAll(env));
  }

  const doc = path.match(/^\/docs\/([^/]+)\/([^/]+)$/);
  if (!(await allowed(request, env, url))) return json(401, { error: 'unauthorized' });

  if (path === '/docs' && request.method === 'GET') {
    let all = await allDocs(env);
    // A Posted card links itself to its post the first time the page reads after the post arrives.
    if (await linkCards(env, all)) all = await allDocs(env);
    return fresh(request, { collections: forPage(all) });
  }

  // The demo has no apps to connect and nothing to pull.
  if (env.DEMO === '1' && (path.startsWith('/connect/') || path === '/pull')) return json(403, { error: 'demo', message: 'This is a demo with sample data, so it pulls nothing.' });

  const conn = path.match(/^\/connect\/(tiktok|instagram|youtube)(\/callback)?$/);
  if (conn) {
    const provider = conn[1] as Provider;
    if (conn[2]) return connectCallback(request, env, url, provider);
    if (request.method === 'DELETE') { await disconnect(env, provider); return json(200, { ok: true }); }
    return connectStart(env, url, provider);
  }

  // Pull now: the hourly pull's work (this week's posts in full, older ones from the list only) without
  // the audience, at most once every 10 minutes counting the hourly pull (mark pulls don't count). The
  // press is logged as a 'press' run first, so a double click can't start two.
  if (path === '/pull' && request.method === 'POST') {
    const since = new Date(Date.now() - PRESS_GAP_MS).toISOString();
    const last = await env.DB.prepare("SELECT started_at FROM station_runs WHERE kind IN ('social', 'press') AND started_at >= ? AND (detail IS NULL OR detail NOT LIKE '%(mark,%') ORDER BY started_at DESC LIMIT 1")
      .bind(since).first<{ started_at: string }>();
    if (last) {
      const wait = Math.max(1, Math.ceil((Date.parse(last.started_at) + PRESS_GAP_MS - Date.now()) / 60_000));
      return json(429, { error: 'too_soon', message: `Pulled under 10 minutes ago. Try again in ${wait} minute${wait === 1 ? '' : 's'}.`, wait });
    }
    await logRun(env, 'press', 'ok', 'Pull now pressed');
    if (env.SOCIAL_PULL) {
      const instance = await env.SOCIAL_PULL.create({ params: { trigger: 'button' } });
      return json(202, { ok: true, workflow: instance.id });
    }
    return json(200, { ok: true, result: await pullAll(env, 'button') });
  }
  if (doc) {
    const [collection, id] = [decodeURIComponent(doc[1]), decodeURIComponent(doc[2])];
    if (!NAME.test(collection) || !NAME.test(id)) return json(400, { error: 'name' });
    if (request.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM station_docs WHERE collection = ? AND id = ?').bind(collection, id).run();
      return json(200, { ok: true });
    }
    if (request.method !== 'PUT' && request.method !== 'PATCH') return json(405, { error: 'method' });
    const body = await readJson(request);
    if (!body) return json(400, { error: 'body' });
    let data = body;
    if (request.method === 'PATCH') {
      const row = await env.DB.prepare('SELECT data FROM station_docs WHERE collection = ? AND id = ?').bind(collection, id).first<{ data: string }>();
      if (!row) return json(404, { error: 'not_found' });
      data = merge(JSON.parse(row.data), body);
    }
    await env.DB.prepare(
      `INSERT INTO station_docs (collection, id, data, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    ).bind(collection, id, JSON.stringify(data), new Date().toISOString()).run();
    return json(200, { ok: true, data });
  }

  // A post's cover, copied at pull time.
  const thumb = path.match(/^\/thumb\/(tiktok|instagram|youtube)\/([A-Za-z0-9_\-.~%]+)$/);
  if (thumb && request.method === 'GET') return coverResponse(env, thumb[1], decodeURIComponent(thumb[2]), request.headers.get('Range'));

  if (path === '/live' && request.method === 'GET') return fresh(request, await liveTables(env));

  return json(404, { error: 'not_found' });
}

// What the page reads besides its records: the posts as pulled (or read from the Sheet),
// and which apps are connected plus the last runs.
async function liveTables(env: Env): Promise<Record<string, unknown>> {
  const [social, src] = await Promise.all([socialTab(env), sources(env)]);
  return { tabs: { 'Social Live': social ?? { error: 'not_synced' } }, sources: src };
}

// Everything the Station holds:
//   collections: every saved record
//   posts:       one flat row per post, pulled numbers with what was typed on top
//   social:      the posts as pulled, untouched
async function exportAll(env: Env): Promise<Record<string, unknown>> {
  const [collections, pulled] = await Promise.all([
    allDocs(env),
    env.DB.prepare('SELECT provider, post_id, data, fetched_at FROM station_social').all<{ provider: string; post_id: string; data: string; fetched_at: string }>(),
  ]);
  const social = pulled.results.map((r) => ({ provider: r.provider, fetchedAt: r.fetched_at, ...(JSON.parse(r.data) as SocialPost) }));
  return { generated_at: new Date().toISOString(), collections, posts: flatPosts(social, collections.poststats ?? [], collections.hookreads ?? [], seriesOf((collections.config ?? []).find((c) => c.id === 'series'))), social };
}

export const POST_COLUMNS = [
  'platform', 'post id', 'date', 'time', 'url', 'series', 'hook', 'song', 'variant', 'views', 'likes', 'comments', 'shares', 'saves',
  '% at 0:03', '% at 0:05', 'watched full %', 'avg watch (s)', '% from for you', 'new followers', 'length (s)',
  'lifetime totals', 'notes', 'muse notes', 'pulled at', 'record updated',
  // YouTube only, pulled: skip rate source, engaged views, share watched, subscribers lost.
  'skip from', 'engaged views', 'avg % watched', 'subscribers lost',
  // The song part the video uses: its name, where it starts and ends in the song, and where its hit lands
  // in the video ("start" or "6s"). Typed, the same on every copy.
  'part', 'part start (s)', 'part end (s)', 'hit',
] as const;
type Rec = Record<string, unknown>;
// A post's series is the key typed on it; the export shows the owner's name for it (series.ts).
// Provider names and the short keys the page and records use (poststats ids are <key>:<post id>).
export const PLAT_KEY: Record<string, string> = { tiktok: 'tt', instagram: 'ig', youtube: 'yt' };
export const PLAT_NAME: Record<string, string> = { tt: 'TikTok', ig: 'Instagram', yt: 'YouTube' };
export function flatPosts(social: (SocialPost & { provider: string; fetchedAt: string })[], stats: Rec[], hookReads: Rec[] = [], series: Series[] = []): (string | number)[][] {
  const seriesLabel = (v: unknown) => { const k = seriesKeyOf(series, v); return k ? series.find((x) => x.key === k)!.name : ''; };
  const recs = new Map(stats.map((r) => [String(r.id), r]));
  // Hooks the pull read off the covers (hook-read.ts); a typed one wins.
  const read = new Map(hookReads.map((r) => [String(r.id), String(r.text ?? '')]));
  const ptDate = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  // The series and song hashtags and the caption fill in what wasn't typed (post-meta.ts).
  const ptTime = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' });
  const pulled3 = (p: Partial<SocialPost>) => (p.skipRate != null ? Math.round((100 - p.skipRate) * 10) / 10 : '');
  const v = (...xs: unknown[]) => { for (const x of xs) if (x != null && x !== '') return x as string | number; return ''; };
  const row = (plat: string, id: string, p: Partial<SocialPost> & { fetchedAt?: string }, r: Rec) => [
    PLAT_NAME[plat] ?? plat, v(r.postId, id), v(r.date, p.createdAt && ptDate(p.createdAt)), v(r.time, p.createdAt && ptTime(p.createdAt)), v(r.url, p.url),
    v(seriesLabel(r.series)), v(r.hook, read.get(`${plat}:${v(r.postId, id)}`), captionHook(p.caption)), '', v(r.variant),
    v(r.views, p.views), v(r.likes, p.likes), v(r.comments, p.comments), v(r.shares, p.shares), v(r.saves, p.saves),
    // Instagram's pulled skip rate wins over a typed one; YouTube's is only ever pulled. A TikTok photo
    // post (length 0) has no skip rate.
    // Through the API, Instagram's and YouTube's skip rates are pulled and win; a typed one wins on TikTok and
    // on any post read from the Sheet. A TikTok photo post (length 0) has none.
    p.duration === 0 && plat === 'tt' ? '' : p.from === 'sheet' || plat === 'tt' ? v(r.r3, pulled3(p)) : plat === 'yt' ? v(pulled3(p)) : v(pulled3(p), r.r3), v(r.ret5, p.ret5), v(r.full), v(r.avgWatch, p.avgWatch), v(r.fyp), v(r.follows, p.follows), v(r.length, p.duration),
    r.lifetime ? 'yes' : '', v(r.notes), v(r.museNote), v(p.fetchedAt), v(r.updatedAt),
    v(p.skipFrom), v(p.engaged), v(p.avgPct), v(p.unfollows),
    v(r.part), v(r.partStart), v(r.partEnd), v(r.hit),
  ];
  const out: (string | number)[][] = [];
  const used = new Set<string>();
  for (const p of social) {
    const plat = PLAT_KEY[p.provider] ?? p.provider, key = `${plat}:${p.id}`;
    used.add(key);
    out.push(row(plat, p.id, p, recs.get(key) ?? {}));
  }
  for (const r of stats) {
    if (used.has(String(r.id)) || !r.date || !r.plat) continue;
    out.push(row(String(r.plat), '', {}, r));
  }
  return out.sort((a, b) => String(b[2]).localeCompare(String(a[2])));
}

export async function allDocs(env: Env): Promise<Record<string, Record<string, unknown>[]>> {
  const { results } = await env.DB.prepare('SELECT collection, id, data FROM station_docs ORDER BY collection, id').all<{ collection: string; id: string; data: string }>();
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const r of results) (out[r.collection] ??= []).push({ id: r.id, ...JSON.parse(r.data) });
  return out;
}

// The stage a card sits in once its video is up: the template's Posted, else the board's last stage.
export const postedStage = (stages: { key: string }[]) => (stages.find((s) => s.key === 'posted') ?? stages[stages.length - 1]).key;
// Posted cards with no post yet get the post whose caption or hook holds the card's hook (matchCardPosts
// in board.ts), saved on the card as `post`, so the link never flips. Runs when the page or the MCP tools
// read. Returns true when a card was linked.
export async function linkCards(env: Env, docs: Record<string, Record<string, unknown>[]>): Promise<boolean> {
  const board = boardOf((docs.config ?? []).find((c) => c.id === 'board'));
  const posted = postedStage(board.stages);
  const cards = (docs.cards ?? []).map((c) => cardOf(c, board));
  if (!cards.some((c) => c.status === posted && !c.post)) return false;
  const { results } = await env.DB.prepare('SELECT provider, post_id, data FROM station_social').all<{ provider: string; post_id: string; data: string }>();
  const extra = new Map<string, string[]>();
  for (const r of docs.hookreads ?? []) if (r.text) (extra.get(String(r.id)) ?? extra.set(String(r.id), []).get(String(r.id))!).push(String(r.text));
  for (const r of docs.poststats ?? []) if (r.hook) (extra.get(String(r.id)) ?? extra.set(String(r.id), []).get(String(r.id))!).push(String(r.hook));
  const ptDate = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: env.TIME_ZONE || 'America/Los_Angeles' });
  const posts: PostText[] = results.map((r) => {
    const p = JSON.parse(r.data) as SocialPost, key = `${PLAT_KEY[r.provider] ?? r.provider}:${r.post_id}`;
    return { key, date: p.createdAt ? ptDate(p.createdAt) : '', text: [p.caption ?? '', ...(extra.get(key) ?? [])] };
  });
  const found = Object.entries(matchCardPosts(cards, posts, posted));
  if (!found.length) return false;
  const at = new Date().toISOString();
  for (const [id, post] of found) {
    await env.DB.prepare("UPDATE station_docs SET data = json_set(data, '$.post', ?), updated_at = ? WHERE collection = 'cards' AND id = ?").bind(post, at, id).run();
  }
  return true;
}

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

// An "update" changes only the fields it names, at any depth, like the
// artifact's database did: updating briefs/x with {responses: {s1: ...}}
// keeps the other responses. Lists and plain values are replaced whole.
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export function merge(base: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) out[k] = isObj(v) && isObj(out[k]) ? merge(out[k] as Record<string, unknown>, v) : v;
  return out;
}

/* ---------- login check ---------- */

export async function allowed(request: Request, env: Env, _url: URL): Promise<boolean> {
  // The local preview server has no Access in front of it. STATION_DEV is set only in .dev.vars, which
  // `wrangler deploy` never uploads.
  if (env.STATION_DEV === '1') return true;
  // A public demo with sample data (DEMO in wrangler.demo.jsonc) is open to anyone with the link.
  if (env.DEMO === '1') return true;
  // The Station's own password login (auth.ts).
  if (await signedIn(request, env)) return true;
  // Cloudflare Access in front, for anyone who set it up.
  if (!env.ACCESS_TEAM || !env.ACCESS_AUD) return false;
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return false;
  return verifyAccessToken(token, env.ACCESS_TEAM, env.ACCESS_AUD);
}

// Not signed in: the page goes to the login, its files just say no.
function denied(url: URL): Response {
  if (url.pathname === '/station' || url.pathname === '/station/' || url.pathname === '/') return loginRedirect(url);
  return new Response('Not available.', { status: 403, headers: { 'Content-Type': 'text/plain', ...HEADERS } });
}

type Jwk = JsonWebKey & { kid: string };
let certs: { keys: Jwk[]; until: number } | null = null;

async function accessKeys(team: string): Promise<Jwk[]> {
  if (certs && certs.until > Date.now()) return certs.keys;
  const res = await fetch(`https://${team}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error('access_certs');
  const body = (await res.json()) as { keys: Jwk[] };
  certs = { keys: body.keys, until: Date.now() + 3600_000 };
  return body.keys;
}

async function verifyAccessToken(token: string, team: string, aud: string): Promise<boolean> {
  try {
    const [h, p, s] = token.split('.');
    const header = JSON.parse(b64urlText(h)) as { kid: string; alg: string };
    const claims = JSON.parse(b64urlText(p)) as { aud: string | string[]; exp: number; iss: string };
    if (header.alg !== 'RS256') return false;
    const jwk = (await accessKeys(team)).find((k) => k.kid === header.kid);
    if (!jwk) return false;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(s), new TextEncoder().encode(`${h}.${p}`));
    const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    return ok && auds.includes(aud) && claims.iss === `https://${team}` && claims.exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

function b64urlBytes(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const b64urlText = (s: string) => new TextDecoder().decode(b64urlBytes(s));
