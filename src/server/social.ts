// The page lays each post's record (poststats) over them: retention at 0:03 and 0:05 and the other numbers
// the APIs don't give are typed on the post in the Station. Without the Workflow binding (older local
// setups) it runs inline instead. App settings (secrets, `wrangler secret put`): TIKTOK_CLIENT_KEY,
// TIKTOK_CLIENT_SECRET (TikTok for Developers, Login Kit + Display API, scopes user.info.basic and
// video.list), IG_APP_ID, IG_APP_SECRET, IG_CONFIG_ID (Meta app, "Instagram API with Unified login":
// Meta's app ID and secret, and the configuration ID from its "Configure your app" step, made with
// permissions instagram_basic and instagram_manage_insights; a professional account). The consent screen
// is Internal, so Google never reviews it and the login doesn't lapse after 7 days. YOUTUBE_CLIENT_ID is
// in wrangler.jsonc vars, YOUTUBE_CLIENT_SECRET is a secret. Google's access token lasts an hour; the
// refresh token (asked for with access_type=offline) keeps the pull going without another login.

import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import { pullSheet, sheetConfigured, type SheetOutcome } from './sheet';
import { applyIgInsights, firstDay, firstHours, logViews, viewSurge, mp4Seconds, instagramPost, marksDue, n, postNudges, tiktokPost, youtubePost, ytScheduled, vanishedPosts, ytSkipRateFrom, ytStillFrom, ytSkipFromEngaged, fullRead, keepDeep, keepCounts, IG_DEEP, type FirstHours, type IgInsights, type Snap, type Nudge, type SocialPost, type YtVideo } from './social-parse';
import { readHooks } from './hook-read';
export type { SocialPost } from './social-parse';

export type Provider = 'tiktok' | 'instagram' | 'youtube';
export const PROVIDERS: Provider[] = ['tiktok', 'instagram', 'youtube'];

// SocialPost, and how each platform's answer becomes one, live in social-parse.ts
// (pure, tested with `npm test`).

type TokenRow = {
  provider: Provider;
  access_token: string;
  refresh_token: string | null;
  expires_at: string | null;
  account: string | null;
  scope: string | null;
  updated_at: string;
};

const TT_AUTH = 'https://www.tiktok.com/v2/auth/authorize/';
const TT_TOKEN = 'https://open.tiktokapis.com/v2/oauth/token/';
const TT_VIDEOS = 'https://open.tiktokapis.com/v2/video/list/';
const TT_USER = 'https://open.tiktokapis.com/v2/user/info/';
const TT_SCOPE = 'user.info.basic,user.info.stats,video.list';
const IG_AUTH = 'https://www.facebook.com/v27.0/dialog/oauth';
// Instagram through Meta's Unified login (Facebook Login for Business with a
// configuration). New Meta apps can't use the older Instagram-only login.
const IG_V = 'v27.0';
const IG_GRAPH = 'https://graph.facebook.com';
const IG_SCOPE = 'instagram_basic,instagram_manage_insights';
const YT_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const YT_TOKEN = 'https://oauth2.googleapis.com/token';
const YT_API = 'https://www.googleapis.com/youtube/v3';
const YT_REPORTS = 'https://youtubeanalytics.googleapis.com/v2/reports';
const YT_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly';
const STATE_COOKIE = 'station_oauth';
// Newest posts listed per pull. Listing is a call or two per platform whatever the count; the per-post
// reads (Instagram's insights, a YouTube video's curve) go only to the posts `fullRead` picks: the first
// week every pull, older ones weekly.
export const MAX_POSTS = 60;
// The most a mark pull reads (newest first, just enough to reach the post at its mark).
export const LIGHT_POSTS = 15;
// Hourly snapshots are kept for a post's first two days (station_hours).
const SNAPSHOT_MS = 50 * 3600_000;
const PLAT_LABEL: Record<Provider, string> = { tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube' };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const redirectUri = (url: URL, provider: Provider) => `${url.origin}/api/station/connect/${provider}/callback`;

export function configured(env: Env, provider: Provider): boolean {
  if (provider === 'youtube') return !!(env.YOUTUBE_CLIENT_ID && env.YOUTUBE_CLIENT_SECRET);
  return provider === 'tiktok' ? !!(env.TIKTOK_CLIENT_KEY && env.TIKTOK_CLIENT_SECRET) : !!(env.IG_APP_ID && env.IG_APP_SECRET && env.IG_CONFIG_ID);
}

/* ---------- connecting an account ---------- */

// The random state goes in a cookie and must come back unchanged, so a stray link can't connect someone
// else's account.
export function connectStart(env: Env, url: URL, provider: Provider): Response {
  if (!configured(env, provider)) return json(409, { error: 'not_configured', provider });
  const state = crypto.randomUUID();
  const target =
    provider === 'tiktok'
      ? `${TT_AUTH}?${new URLSearchParams({ client_key: env.TIKTOK_CLIENT_KEY!, scope: TT_SCOPE, response_type: 'code', redirect_uri: redirectUri(url, provider), state })}`
      : provider === 'youtube'
      // offline + consent: Google hands out a refresh token every time, so a reconnect always works
      ? `${YT_AUTH}?${new URLSearchParams({ client_id: env.YOUTUBE_CLIENT_ID!, redirect_uri: redirectUri(url, provider), response_type: 'code', scope: YT_SCOPE, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state })}`
      : `${IG_AUTH}?${new URLSearchParams({ client_id: env.IG_APP_ID!, config_id: env.IG_CONFIG_ID!, redirect_uri: redirectUri(url, provider), response_type: 'code', state })}`;
  return new Response(null, {
    status: 302,
    headers: {
      Location: target,
      'Set-Cookie': `${STATE_COOKIE}=${provider}:${state}; Path=/api/station/connect; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
    },
  });
}

export async function connectCallback(request: Request, env: Env, url: URL, provider: Provider): Promise<Response> {
  const home = url.pathname.startsWith('/api/') && !url.hostname.startsWith('station.') ? '/station' : '/';
  const back = (note: string) => Response.redirect(`${url.origin}${home}?connected=${note}#posts`, 302);
  const cookie = (request.headers.get('Cookie') || '').match(new RegExp(`${STATE_COOKIE}=([^;]+)`))?.[1] ?? '';
  const state = url.searchParams.get('state') ?? '';
  const code = url.searchParams.get('code') ?? '';
  if (!code || cookie !== `${provider}:${state}`) return back(`${provider}-failed`);
  try {
    const exchange = provider === 'tiktok' ? tiktokExchange : provider === 'youtube' ? youtubeExchange : instagramExchange;
    const row = await exchange(env, code, redirectUri(url, provider));
    await saveToken(env, row);
    await logRun(env, 'connect', 'ok', `${provider} connected${row.account ? ` (${row.account})` : ''}`);
    return back(provider);
  } catch (e) {
    await logRun(env, 'connect', 'error', `${provider}: ${String((e as Error).message || e).slice(0, 200)}`);
    return back(`${provider}-failed`);
  }
}

async function tiktokExchange(env: Env, code: string, redirect: string): Promise<TokenRow> {
  const res = await fetch(TT_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_key: env.TIKTOK_CLIENT_KEY!, client_secret: env.TIKTOK_CLIENT_SECRET!, code, grant_type: 'authorization_code', redirect_uri: redirect }),
  });
  const t = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; open_id?: string; error?: string; error_description?: string };
  if (!t.access_token) throw new Error(t.error_description || t.error || 'tiktok_token');
  let account = t.open_id ?? null;
  try {
    const u = await fetch(`${TT_USER}?fields=display_name`, { headers: { Authorization: `Bearer ${t.access_token}` } });
    const d = (await u.json()) as { data?: { user?: { display_name?: string } } };
    if (d.data?.user?.display_name) account = d.data.user.display_name;
  } catch {}
  return {
    provider: 'tiktok',
    access_token: t.access_token,
    refresh_token: t.refresh_token ?? null,
    expires_at: new Date(Date.now() + (t.expires_in ?? 86400) * 1000).toISOString(),
    account,
    scope: t.scope ?? null,
    updated_at: new Date().toISOString(),
  };
}

async function instagramExchange(env: Env, code: string, redirect: string): Promise<TokenRow> {
  const q = new URLSearchParams({ client_id: env.IG_APP_ID!, client_secret: env.IG_APP_SECRET!, redirect_uri: redirect, code: code.replace(/#_$/, '') });
  const t = (await (await fetch(`${IG_GRAPH}/${IG_V}/oauth/access_token?${q}`)).json()) as { access_token?: string; expires_in?: number; error?: { message?: string } };
  if (!t.access_token) throw new Error(t.error?.message || 'instagram_token');
  let accessToken = t.access_token, expiresIn = t.expires_in;
  // A short-lived token (an hour or two) is swapped for a long-lived one (60 days) at
  // once; a system-user token set to never expire comes back without expires_in.
  if (expiresIn && expiresIn < 86400) {
    try { const l = await igLongLived(env, accessToken); if (l.access_token) { accessToken = l.access_token; expiresIn = l.expires_in; } } catch {}
  }
  // keep the token even if the account lookup fails, so a fix needs no new login
  let ig: { id: string; username: string | null } | null = null, lookupErr = '';
  try { ig = await instagramAccount(env, accessToken); } catch (e) { lookupErr = String((e as Error).message || e); }
  if (!ig) await logRun(env, 'connect', 'error', lookupErr.slice(0, 400));
  return {
    provider: 'instagram',
    access_token: accessToken,
    refresh_token: null,
    // a system-user token set to never expire comes back without expires_in
    expires_at: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null,
    account: ig ? ig.username ?? ig.id : null,
    scope: IG_SCOPE,
    updated_at: new Date().toISOString(),
  };
}

async function youtubeExchange(env: Env, code: string, redirect: string): Promise<TokenRow> {
  const res = await fetch(YT_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.YOUTUBE_CLIENT_ID!, client_secret: env.YOUTUBE_CLIENT_SECRET!, code, grant_type: 'authorization_code', redirect_uri: redirect }),
  });
  const t = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string };
  if (!t.access_token) throw new Error(t.error_description || t.error || 'youtube_token');
  let account: string | null = null;
  try { account = (await youtubeChannel(t.access_token)).name; } catch {}
  return {
    provider: 'youtube',
    access_token: t.access_token,
    refresh_token: t.refresh_token ?? null,
    expires_at: new Date(Date.now() + (t.expires_in ?? 3600) * 1000).toISOString(),
    account,
    scope: t.scope ?? YT_SCOPE,
    updated_at: new Date().toISOString(),
  };
}

// The channel the login belongs to: its handle, subscriber count and the playlist that holds every upload.
async function youtubeChannel(token: string): Promise<{ id: string; name: string | null; subscribers: number | null; uploads: string | null }> {
  const r = (await (await fetch(`${YT_API}/channels?part=snippet,statistics,contentDetails&mine=true`, { headers: { Authorization: `Bearer ${token}` } })).json()) as {
    items?: { id: string; snippet?: { title?: string; customUrl?: string }; statistics?: { subscriberCount?: string; hiddenSubscriberCount?: boolean }; contentDetails?: { relatedPlaylists?: { uploads?: string } } }[];
    error?: { message?: string };
  };
  if (r.error) throw new Error(`youtube: ${r.error.message ?? 'error'}`);
  const c = r.items?.[0];
  if (!c) throw new Error('youtube: this Google login has no YouTube channel');
  return {
    id: c.id,
    name: c.snippet?.customUrl ?? c.snippet?.title ?? null,
    subscribers: c.statistics?.hiddenSubscriberCount ? null : n(c.statistics?.subscriberCount),
    uploads: c.contentDetails?.relatedPlaylists?.uploads ?? null,
  };
}

// Meta's long-lived token exchange: a valid token (short or long-lived) for a fresh
// 60-day one. Used after the login and again when a token is about to run out.
async function igLongLived(env: Env, token: string): Promise<{ access_token?: string; expires_in?: number; error?: { message?: string } }> {
  const q = new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: env.IG_APP_ID!, client_secret: env.IG_APP_SECRET!, fb_exchange_token: token });
  return (await (await fetch(`${IG_GRAPH}/${IG_V}/oauth/access_token?${q}`)).json()) as { access_token?: string; expires_in?: number; error?: { message?: string } };
}

// The Instagram account the token can read. A Unified login token belongs to a
// system user, so /me isn't the Instagram account. Three ways to find it, in
// order: the accounts assigned to the token, the account the permissions were
// granted on (Meta's token inspector lists it), and an Instagram account linked
// to a Facebook Page. Each failure's message is kept for the run log.
async function instagramAccount(env: Env, token: string): Promise<{ id: string; username: string | null }> {
  const errs: string[] = [];
  // Set when Meta doesn't list the account on the token (seen with Unified login):
  // the ID from Business settings > Instagram profiles (wrangler.jsonc vars).
  if (env.IG_ACCOUNT_ID){
    const r = (await (await fetch(`${IG_GRAPH}/${IG_V}/${env.IG_ACCOUNT_ID}?fields=username&access_token=${token}`)).json()) as { username?: string };
    return { id: env.IG_ACCOUNT_ID, username: r.username ?? null };
  }
  const get = async (path: string) => {
    const r = (await (await fetch(`${IG_GRAPH}/${IG_V}/${path}`)).json()) as Record<string, any>;
    if (r.error) errs.push(`${path.split('?')[0]}: ${r.error.message ?? 'error'}`);
    return r;
  };
  const a = await get(`me/assigned_instagram_accounts?fields=id,username&access_token=${token}`);
  if (a.data?.[0]) return { id: a.data[0].id, username: a.data[0].username ?? null };
  const d = await get(`debug_token?input_token=${token}&access_token=${env.IG_APP_ID}|${env.IG_APP_SECRET}`);
  const scopes: { scope: string; target_ids?: string[] }[] = d.data?.granular_scopes ?? [];
  const id = (scopes.find(x => x.scope === 'instagram_basic') ?? scopes.find(x => x.scope.startsWith('instagram_') && x.target_ids?.length))?.target_ids?.[0];
  if (id){
    const u = await get(`${id}?fields=username&access_token=${token}`);
    return { id, username: u.username ?? null };
  }
  const p = await get(`me/accounts?fields=instagram_business_account{id,username}&access_token=${token}`);
  const b = (p.data as { instagram_business_account?: { id: string; username?: string } }[] | undefined)?.find(x => x.instagram_business_account)?.instagram_business_account;
  if (b) return { id: b.id, username: b.username ?? null };
  throw new Error(`instagram: no Instagram account on this login (${errs.join('; ') || `scopes: ${scopes.map(x => x.scope).join(',') || 'none'}`})`.slice(0, 400));
}

async function saveToken(env: Env, t: TokenRow): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO station_tokens (provider, access_token, refresh_token, expires_at, account, scope, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (provider) DO UPDATE SET access_token = excluded.access_token, refresh_token = excluded.refresh_token, expires_at = excluded.expires_at,
       account = excluded.account, scope = excluded.scope, updated_at = excluded.updated_at`,
  )
    .bind(t.provider, t.access_token, t.refresh_token, t.expires_at, t.account, t.scope, t.updated_at)
    .run();
}

export async function disconnect(env: Env, provider: Provider): Promise<void> {
  await env.DB.prepare('DELETE FROM station_tokens WHERE provider = ?').bind(provider).run();
  await logRun(env, 'connect', 'ok', `${provider} disconnected`);
}

// A token that still works, refreshing it first when it is about to expire.
// TikTok tokens last a day (refresh token 365 days). Instagram's (Unified login,
// a system-user token) last as long as the configuration says; set it to never.
async function freshToken(env: Env, provider: Provider): Promise<TokenRow | null> {
  const row = await env.DB.prepare('SELECT * FROM station_tokens WHERE provider = ?').bind(provider).first<TokenRow>();
  if (!row) return null;
  const expiresIn = row.expires_at ? Date.parse(row.expires_at) - Date.now() : Infinity;
  if (provider === 'tiktok' && expiresIn < 3600_000 && row.refresh_token) {
    const res = await fetch(TT_TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_key: env.TIKTOK_CLIENT_KEY!, client_secret: env.TIKTOK_CLIENT_SECRET!, grant_type: 'refresh_token', refresh_token: row.refresh_token }),
    });
    const t = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; error_description?: string };
    if (!t.access_token) throw new Error(`tiktok refresh: ${t.error_description || 'failed'}`);
    const next = { ...row, access_token: t.access_token, refresh_token: t.refresh_token ?? row.refresh_token, expires_at: new Date(Date.now() + (t.expires_in ?? 86400) * 1000).toISOString(), updated_at: new Date().toISOString() };
    await saveToken(env, next);
    return next;
  }
  // Google's access token lasts an hour, and the pull runs every hour, so it is
  // refreshed nearly every time. A refused refresh (the login was removed in the
  // Google account) means connecting again.
  if (provider === 'youtube' && expiresIn < 300_000) {
    if (!row.refresh_token) throw new Error('youtube: no refresh token, connect again');
    const res = await fetch(YT_TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: env.YOUTUBE_CLIENT_ID!, client_secret: env.YOUTUBE_CLIENT_SECRET!, grant_type: 'refresh_token', refresh_token: row.refresh_token }),
    });
    const t = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };
    if (!t.access_token) throw new Error(`youtube refresh: ${t.error_description || t.error || 'failed'}${t.error === 'invalid_grant' ? ', connect again' : ''}`);
    const next = { ...row, access_token: t.access_token, refresh_token: t.refresh_token ?? row.refresh_token, expires_at: new Date(Date.now() + (t.expires_in ?? 3600) * 1000).toISOString(), updated_at: new Date().toISOString() };
    await saveToken(env, next);
    return next;
  }
  if (provider === 'instagram' && row.expires_at && expiresIn > 0 && expiresIn < 7 * 86400_000) {
    try {
      const t = await igLongLived(env, row.access_token);
      if (t.access_token) {
        const next = { ...row, access_token: t.access_token, expires_at: t.expires_in ? new Date(Date.now() + t.expires_in * 1000).toISOString() : null, updated_at: new Date().toISOString() };
        await saveToken(env, next);
        return next;
      }
    } catch {}
  }
  return row;
}

/* ---------- pulling posts ---------- */

async function pullTikTok(env: Env, token: TokenRow, max = MAX_POSTS): Promise<SocialPost[]> {
  const fields = 'id,create_time,share_url,video_description,title,duration,view_count,like_count,comment_count,share_count,cover_image_url';
  const out: SocialPost[] = [];
  let cursor: number | undefined;
  while (out.length < max) {
    const res = await fetch(`${TT_VIDEOS}?fields=${fields}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ max_count: 20, ...(cursor ? { cursor } : {}) }),
    });
    const body = (await res.json()) as {
      data?: { videos?: Record<string, unknown>[]; cursor?: number; has_more?: boolean };
      error?: { code?: string; message?: string };
    };
    if (body.error && body.error.code && body.error.code !== 'ok') throw new Error(`tiktok: ${body.error.code} ${body.error.message ?? ''}`.trim());
    for (const v of body.data?.videos ?? []) out.push(tiktokPost(v));
    if (!body.data?.has_more || !body.data.cursor) break;
    cursor = body.data.cursor;
  }
  return out;
}

// What a pull looks up once and hands to every step that needs it: the Instagram
// account behind the token, the YouTube channel. Each used to be fetched again by the
// follower count and the audience pull (three or four identical calls a pull).
// prev: what the last pull stored, by post id. weekly: the Sunday pull, every post gets
// its per-post read. deep: how many did this pull (for the run log).
type PullCtx = { ig?: { id: string; username: string | null }; yt?: Awaited<ReturnType<typeof youtubeChannel>>; held?: string[]; prev?: Map<string, SocialPost>; weekly?: boolean; deep?: number; jumps?: number };
// Whether this post gets its per-post read this pull (`fullRead`), counting the jumps:
// at most 6 old posts a pull on a jump, so a wave of likes can't cost a weekly read.
function readsFull(ctx: PullCtx, post: SocialPost, nowMs: number): boolean {
  const why = fullRead(post, ctx.prev?.get(post.id), nowMs, !!ctx.weekly);
  if (why === 'jump') { ctx.jumps = (ctx.jumps ?? 0) + 1; if (ctx.jumps > 6) return false; }
  if (why) ctx.deep = (ctx.deep ?? 0) + 1;
  return why != null;
}

// A video's length from its file: the first 256 KB, else the last (where some files keep
// the header). Two small range requests at most, never the whole video.
async function videoSeconds(url: string): Promise<number | null> {
  for (const range of ['bytes=0-262143', 'bytes=-262144']) {
    const r = await fetch(url, { headers: { Range: range } });
    if (!r.ok) return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    const s = mp4Seconds(buf.subarray(0, 262144 * 2));
    if (s != null) return s;
    if (r.status !== 206) return null; // the server sent the whole file and it had no header
  }
  return null;
}

async function pullInstagram(env: Env, token: TokenRow, ctx: PullCtx = {}, max = MAX_POSTS): Promise<SocialPost[]> {
  const fields = 'id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count,thumbnail_url,media_url';
  const ig = ctx.ig ?? (ctx.ig = await instagramAccount(env, token.access_token));
  const res = await fetch(`${IG_GRAPH}/${IG_V}/${ig.id}/media?fields=${fields}&limit=${max}&access_token=${token.access_token}`);
  const body = (await res.json()) as { data?: Record<string, unknown>[]; error?: { message?: string } };
  if (body.error) throw new Error(`instagram: ${body.error.message ?? 'error'}`);
  const out: SocialPost[] = [];
  const nowMs = Date.now(), at = new Date(nowMs).toISOString();
  const postOf = async (m: Record<string, unknown>): Promise<SocialPost> => {
    const post = instagramPost(m);
    // Past its first week, a post keeps its last read's numbers between weekly reads.
    if (!readsFull(ctx, post, nowMs)) return keepDeep(post, ctx.prev!.get(post.id)!, IG_DEEP);
    // Reels and feed posts carry insights; stories and some types don't. A
    // refusal for one post is not a reason to drop the rest.
    try {
      // Reels also tell the average watch time per play (milliseconds) and the skip
      // rate (the share gone by 0:03, the Station's own skip rate). They land on the
      // post's avgWatch (seconds) and skipRate, where a typed value still wins. Feed
      // posts don't have them (Meta refuses the metric for that media type).
      const base = post.type === 'reels' ? 'views,reach,saved,shares' : 'views,reach,saved';
      const ask = async (metrics: string) => (await (await fetch(`${IG_GRAPH}/${IG_V}/${post.id}/insights?metric=${metrics}&access_token=${token.access_token}`)).json()) as IgInsights;
      let ins = await ask(post.type === 'reels' ? `${base},ig_reels_avg_watch_time,reels_skip_rate` : base);
      // Should Meta ever refuse the Reels metrics, the counts must still come through.
      if (ins.error && post.type === 'reels') ins = await ask(base);
      applyIgInsights(post, ins);
      if (!ins.error) post.deepAt = at;
    } catch {}
    return post;
  };
  // Six posts' insights at a time: one request each, so 60 posts take seconds, not a minute.
  const media = body.data ?? [];
  for (let i = 0; i < media.length; i += 6) out.push(...(await Promise.all(media.slice(i, i + 6).map(postOf))));
  return out;
}

// YouTube: the newest uploads (Shorts and long videos alike; `type` says which), their
// public counts from the Data API, then shares, average watch time and subscribers
// gained per video from the Analytics API. Analytics runs two or three days behind and
// a refusal there never fails the pull; the counts still come through. The skip rate is
// worked out from each video's retention curve (ytSkipRate): YouTube's own "Viewed vs
// swiped away" lives in YouTube Studio only.
const ptToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
type YtReport = { columnHeaders?: { name: string }[]; rows?: (string | number)[][]; error?: { message?: string } };
async function ytReport(token: string, q: Record<string, string>): Promise<YtReport> {
  const params = new URLSearchParams({ ids: 'channel==MINE', startDate: '2006-01-01', endDate: ptToday(), ...q });
  const r = (await (await fetch(`${YT_REPORTS}?${params}`, { headers: { Authorization: `Bearer ${token}` } })).json()) as YtReport;
  if (r.error) throw new Error(`youtube analytics: ${r.error.message ?? 'error'}`);
  return r;
}
async function pullYouTube(env: Env, token: TokenRow, ctx: PullCtx = {}, max = MAX_POSTS): Promise<SocialPost[]> {
  const auth = { headers: { Authorization: `Bearer ${token.access_token}` } };
  const ch = ctx.yt ?? (ctx.yt = await youtubeChannel(token.access_token));
  if (!ch.uploads) return [];
  const ids: string[] = [];
  let page = '';
  while (ids.length < max) {
    const r = (await (await fetch(`${YT_API}/playlistItems?part=contentDetails&maxResults=${Math.min(50, max)}&playlistId=${ch.uploads}${page ? `&pageToken=${page}` : ''}`, auth)).json()) as {
      items?: { contentDetails?: { videoId?: string } }[]; nextPageToken?: string; error?: { message?: string; errors?: { reason?: string }[] };
    };
    // A channel with no uploads yet has no uploads playlist to read.
    if (r.error) { if (r.error.errors?.some((e) => e.reason === 'playlistNotFound')) break; throw new Error(`youtube: ${r.error.message ?? 'error'}`); }
    for (const it of r.items ?? []) if (it.contentDetails?.videoId) ids.push(it.contentDetails.videoId);
    if (!r.nextPageToken) break;
    page = r.nextPageToken;
  }
  ids.length = Math.min(ids.length, max);
  const out: SocialPost[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const r = (await (await fetch(`${YT_API}/videos?part=snippet,statistics,contentDetails,status&id=${ids.slice(i, i + 50).join(',')}`, auth)).json()) as { items?: YtVideo[]; error?: { message?: string } };
    if (r.error) throw new Error(`youtube: ${r.error.message ?? 'error'}`);
    for (const v of r.items ?? []) {
      if (ytScheduled(v)) (ctx.held ??= []).push(v.id);
      else out.push(youtubePost(v));
    }
  }
  if (out.length) {
    try {
      const rep = await ytReport(token.access_token, { dimensions: 'video', metrics: 'views,shares,averageViewDuration,averageViewPercentage,subscribersGained,subscribersLost', sort: '-views', maxResults: '200' });
      const cols = (rep.columnHeaders ?? []).map((c) => c.name);
      const at = (row: (string | number)[], k: string) => (cols.includes(k) ? n(row[cols.indexOf(k)]) : null);
      const byId = new Map((rep.rows ?? []).map((row) => [String(row[0]), row]));
      for (const p of out) {
        const row = byId.get(p.id);
        if (!row) continue;
        p.shares = at(row, 'shares');
        p.avgWatch = at(row, 'averageViewDuration');
        p.avgPct = at(row, 'averageViewPercentage');
        p.follows = at(row, 'subscribersGained');
        p.unfollows = at(row, 'subscribersLost');
      }
      // Engaged views (Shorts), in a report of their own so a refusal of this newer metric never costs the
      // numbers above. Only a stand-in skip rate until the curve is read: YouTube's Shorts views count
      // every replay, so views not engaged overstate the skips on a Short that loops (71% on an 11s Short
      // watched 159%).
      const engaged = await ytReport(token.access_token, { dimensions: 'video', metrics: 'views,engagedViews', sort: '-views', maxResults: '200' })
        .catch(async (e) => { await logRun(env, 'note', 'partial', `youtube engaged views: ${String((e as Error).message || e)}`.slice(0, 300)); return null; });
      const eCols = (engaged?.columnHeaders ?? []).map((c) => c.name);
      const eById = new Map((engaged?.rows ?? []).map((row) => [String(row[0]), row]));
      for (const p of out) {
        const row = eById.get(p.id);
        if (!row || p.type !== 'short') continue;
        p.engaged = n(row[eCols.indexOf('engagedViews')]);
        const skip = ytSkipFromEngaged(n(row[eCols.indexOf('views')]), p.engaged);
        if (skip != null) { p.skipRate = skip; p.skipFrom = 'engaged'; }
      }
      // The rest get the skip rate from their retention curve, six videos at a time: one
      // report per video, so past the first week only on the weekly read (fullRead), the
      // curve's skip rate kept in between.
      const nowMs = Date.now(), readAt = new Date(nowMs).toISOString();
      // Every video read in full gets its curve read, for the skip rate and the share still watching at
      // 0:05 (ret5, kept in the data, not shown on the page). The curve's skip rate wins over the engaged
      // one; between reads a post keeps its last curve skip rate.
      const curve = out.filter((p) => {
        if (readsFull(ctx, p, nowMs)) { p.deepAt = readAt; return true; }
        const was = ctx.prev?.get(p.id);
        if (was) keepDeep(p, was, was.skipFrom === 'curve' || p.skipFrom !== 'engaged' ? ['skipRate', 'skipFrom', 'ret5', 'deepAt'] : ['ret5', 'deepAt']);
        return false;
      });
      for (let i = 0; i < curve.length; i += 6) await Promise.all(curve.slice(i, i + 6).map(async (p) => {
        const c = await ytCurve(token.access_token, p.id).catch(() => null);
        p.ret5 = ytStillFrom(c?.rows, p.duration);
        const cs = ytSkipRateFrom(c?.rows, p.duration);
        if (cs != null) { p.skipRate = cs; p.skipFrom = 'curve'; }
      }));
    } catch (e) {
      // Its own log line ('note', not 'social', so the page's last-pull time stays the pull's).
      await logRun(env, 'note', 'partial', String((e as Error).message || e).slice(0, 300));
    }
  }
  return out;
}

// The share of views gone by 0:03, the same skip rate the Station uses everywhere, read
// off the video's audience retention curve (Analytics: audienceWatchRatio by
// elapsedVideoTimeRatio, 100 points from start to end): the ratio still watching at
// 3 seconds, straight-line between the two nearest points, taken from 100%.
// Replays: a Short loops, and every loop passes the start and 0:03 again, so the curve
// counts it twice over. The start of the curve gives the loops away: anything above 100%
// there is replays (nobody can start a video more than once without replaying it). That
// excess comes off the 0:03 ratio before the skip rate is figured, so a replay is
// neither a skip nor a stay: skip = 1 - (r3 - (r0 - 1)) = 1 + r0 - 1 - r3 when r0 > 1.
// When early swipes and loops both happen, the start under-shows the loops, so the
// skip rate can still read a little low. An estimate, so it can differ from Studio's
// "swiped away"; a typed skip rate still wins on the page. Null when
// YouTube has no curve yet (too few views, or the 2 to 3 days Analytics runs behind).
// The curve itself; ytSkipRateFrom and ytStillFrom (0:05) read off it.
const ytCurve = (token: string, id: string) => ytReport(token, { dimensions: 'elapsedVideoTimeRatio', metrics: 'audienceWatchRatio', filters: `video==${id}`, sort: 'elapsedVideoTimeRatio' });

// Copy each post's cover image into D1 the first time it's seen. Best effort: a cover that won't load
// never fails the pull. Until then, or when a transformation fails, the original is kept as before (an
// Instagram photo's media_url is the full-size image, close to a megabyte). A cover that can't be kept
// (too big, not an image, won't load) gets a marker row (mime 'none', no bytes) so the pull doesn't fetch
// it again every hour; a marker older than a week is tried once more. Where the bytes live: in the R2
// bucket when one is bound (THUMBS, wrangler.jsonc; key thumbs/<provider>/<post id>), with the D1 row
// holding only the mime and the time; without the binding they stay in the D1 row as before. A copy still
// in D1 moves to R2 the first time it is served.
const MAX_COVER = 1_500_000;
const COVER_RETRY_MS = 7 * 86400_000;
const SMALL = { cf: { image: { width: 160, height: 216, fit: 'cover', format: 'webp', quality: 82 } } } as RequestInit;
async function fetchCover(src: string): Promise<{ mime: string; buf: ArrayBuffer } | null> {
  for (const init of [SMALL, {}]) {
    try {
      const res = await fetch(src, init);
      const mime = (res.headers.get('Content-Type') || '').split(';')[0].trim();
      // A transformation that didn't happen says so in Cf-Resized; the plain fetch follows.
      if (init === SMALL && /err=/.test(res.headers.get('Cf-Resized') || '')) continue;
      if (!res.ok || !mime.startsWith('image/')) continue;
      const buf = await res.arrayBuffer();
      if (!buf.byteLength || buf.byteLength > MAX_COVER) continue;
      return { mime, buf };
    } catch {}
  }
  return null;
}
export async function saveCovers(env: Env, provider: Provider, posts: SocialPost[], now: string): Promise<void> {
  try {
    const { results } = await env.DB.prepare('SELECT post_id, mime, fetched_at FROM station_thumbs WHERE provider = ?').bind(provider).all<{ post_id: string; mime: string; fetched_at: string }>();
    const have = new Set(results.filter((r) => r.mime !== 'none' || Date.now() - Date.parse(r.fetched_at) < COVER_RETRY_MS).map((r) => r.post_id));
    const upsert = env.DB.prepare(
      `INSERT INTO station_thumbs (provider, post_id, mime, data, fetched_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (provider, post_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, fetched_at = excluded.fetched_at`,
    );
    for (const p of posts) {
      if (!p.cover || have.has(p.id)) continue;
      let got: { mime: string; buf: ArrayBuffer } | null = null;
      for (const src of [p.cover, p.coverAlt]) if (src && !got) got = await fetchCover(src);
      try {
        if (!got) await upsert.bind(provider, p.id, 'none', new ArrayBuffer(0), now).run();
        else if (env.THUMBS) {
          await env.THUMBS.put(thumbKey(provider, p.id), got.buf, { httpMetadata: { contentType: got.mime } });
          await upsert.bind(provider, p.id, got.mime, new ArrayBuffer(0), now).run();
        } else await upsert.bind(provider, p.id, got.mime, got.buf, now).run();
      } catch {}
    }
  } catch {}
}

// One post's saved cover, for /api/station/thumb/<provider>/<post id>.
export const thumbKey = (provider: string, postId: string) => `thumbs/${provider}/${postId}`;
// `range` (the request's Range header) answers part of a file with 206: Safari won't play a video without
// it.
export async function coverResponse(env: Env, provider: string, postId: string, range?: string | null): Promise<Response> {
  // Files that came from other sites: never guessed at as another type, never run as a page.
  const headers = (mime: string) => ({ 'Content-Type': mime, 'Cache-Control': 'private, max-age=604800, immutable', 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
  if (env.THUMBS) {
    const key = thumbKey(provider, postId);
    // Only "from here on" ranges; a suffix range or one past the end gets the whole file below.
    if (range && /^bytes=\d+-\d*$/.test(range.trim())) {
      const obj = await env.THUMBS.get(key, { range: new Headers({ Range: range }) }).catch(() => null);
      if (obj && 'body' in obj) {
        const r = obj.range as { offset?: number; length?: number } | undefined;
        const start = r?.offset ?? 0, len = r?.length ?? obj.size - start;
        return new Response(obj.body, { status: 206, headers: { ...headers(obj.httpMetadata?.contentType || 'image/jpeg'), 'Content-Range': `bytes ${start}-${start + len - 1}/${obj.size}`, 'Content-Length': String(len) } });
      }
    }
    const obj = await env.THUMBS.get(key);
    if (obj) return new Response(obj.body, { headers: { ...headers(obj.httpMetadata?.contentType || 'image/jpeg'), 'Content-Length': String(obj.size) } });
  }
  const row = await env.DB.prepare('SELECT mime, data FROM station_thumbs WHERE provider = ? AND post_id = ?').bind(provider, postId).first<{ mime: string; data: ArrayBuffer | number[] }>();
  if (!row || row.mime === 'none') return new Response('not found', { status: 404 });
  const bytes = row.data instanceof ArrayBuffer ? new Uint8Array(row.data) : new Uint8Array(row.data);
  if (!bytes.byteLength) return new Response('not found', { status: 404 });
  // Still in D1 with a bucket bound: move it over, and keep only the mime in the row.
  if (env.THUMBS) {
    try {
      await env.THUMBS.put(thumbKey(provider, postId), bytes, { httpMetadata: { contentType: row.mime } });
      await env.DB.prepare('UPDATE station_thumbs SET data = ? WHERE provider = ? AND post_id = ?').bind(new ArrayBuffer(0), provider, postId).run();
    } catch {}
  }
  return new Response(bytes, { headers: headers(row.mime) });
}

export type PullOutcome = { provider: Provider; posts?: number; deep?: number; skipped?: string; error?: string } | SheetOutcome;

// One platform: fresh token, fetch, store. Throws so a Workflow step can retry.
// `max` is how many of the newest posts to list (all 60, or a mark pull's few).
// `extras`: the follower count too (not on a mark pull). `opts.weekly`: every post
// gets its per-post read (the Sunday pull).
export type PullOpts = { weekly?: boolean };
export async function pullOne(env: Env, provider: Provider, max = MAX_POSTS, extras = true, opts: PullOpts = {}): Promise<PullOutcome> {
  if (!configured(env, provider)) return { provider, skipped: 'not configured' };
  const token = await freshToken(env, provider);
  if (!token) return { provider, skipped: 'not connected' };
  // What the last pull stored: for the per-post reads (fullRead) and the nudges (a post
  // that crossed a tier, a new post).
  const prevRows = await env.DB.prepare('SELECT post_id, data, fetched_at FROM station_social WHERE provider = ?').bind(provider).all<{ post_id: string; data: string; fetched_at: string }>();
  const prev = new Map(prevRows.results.map((r) => [r.post_id, JSON.parse(r.data) as SocialPost]));
  const lastSeen = new Map(prevRows.results.map((r) => [r.post_id, r.fetched_at]));
  const ctx: PullCtx = { prev, weekly: !!opts.weekly };
  const posts = provider === 'tiktok' ? await pullTikTok(env, token, max) : provider === 'youtube' ? await pullYouTube(env, token, ctx, max) : await pullInstagram(env, token, ctx, max);
  const now = new Date().toISOString(), nowMs = Date.parse(now);
  // A blank answer never overwrites real numbers: those posts keep their best known counts (keepCounts). A
  // post blanked before this guard existed gets its best first-hours row back.
  const blank = posts.filter((p) => p.views === 0 && prev.has(p.id));
  if (blank.length) {
    const best = new Map<string, Snap>();
    try {
      const { results } = await env.DB.prepare(`SELECT post_id, at, views, likes, comments, shares FROM station_hours WHERE provider = ? AND views > 0 AND post_id IN (${blank.map(() => '?').join(',')}) ORDER BY views`).bind(provider, ...blank.map((p) => p.id)).all<Snap & { post_id: string }>();
      for (const { post_id, ...r } of results) best.set(post_id, r);
    } catch {}
    for (let i = 0; i < posts.length; i++) if (posts[i].views === 0) posts[i] = keepCounts(posts[i], prev.get(posts[i].id), best.get(posts[i].id));
  }
  // Scheduled posts aren't shown until they're posted: drop any copy an earlier pull stored.
  if (ctx.held?.length) {
    const q = ctx.held.map(() => '?').join(',');
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM station_social WHERE provider = ? AND post_id IN (${q})`).bind(provider, ...ctx.held),
      env.DB.prepare(`DELETE FROM station_hours WHERE provider = ? AND post_id IN (${q})`).bind(provider, ...ctx.held),
    ]).catch(() => {});
  }
  await saveCovers(env, provider, posts, now);
  await readHooks(env, provider, posts);
  // Deleted on the app: the Station keeps it. Its last pulled numbers are final; it is stamped `removed`,
  // its first hours are folded in now (no later pull lists it to fold them), and the mark pulls leave it
  // alone.
  const gone = vanishedPosts([...prev.values()].filter((p) => !p.removed).map((p) => ({ id: p.id, createdAt: p.createdAt, seen: lastSeen.get(p.id) })), posts, nowMs);
  if (gone.length) {
    try {
      const { results } = await env.DB.prepare(`SELECT post_id, at, views, likes, comments, shares FROM station_hours WHERE provider = ? AND post_id IN (${gone.map(() => '?').join(',')}) ORDER BY at`).bind(provider, ...gone).all<Snap & { post_id: string }>();
      const byPost = new Map<string, Snap[]>();
      for (const { post_id, ...r } of results) (byPost.get(post_id) ?? byPost.set(post_id, []).get(post_id)!).push(r);
      const keep = gone.map((id) => {
        const p = { ...prev.get(id)!, removed: now };
        const snaps = byPost.get(id) ?? [];
        if (!p.first) { const marks: FirstHours = firstHours(p.createdAt, snaps); if (Object.keys(marks).length) p.first = marks; }
        if (!p.track) { const track = firstDay(p.createdAt, snaps); if (track.length) p.track = track; }
        return env.DB.prepare('UPDATE station_social SET data = ? WHERE provider = ? AND post_id = ?').bind(JSON.stringify(p), provider, id);
      });
      await env.DB.batch(keep);
      await env.DB.prepare(`DELETE FROM station_hours WHERE provider = ? AND post_id IN (${gone.map(() => '?').join(',')})`).bind(provider, ...gone).run();
    } catch {}
  }
  const nudges: Nudge[] = [];
  for (const p of posts) nudges.push(...postNudges(PLAT_LABEL[provider], prev.get(p.id) ?? null, p, nowMs));
  // Instagram sends no video length: keep the one read before, else read it from the file
  // (a few new Reels a pull at most, best effort).
  if (provider === 'instagram') {
    for (const p of posts) if (p.duration == null && prev.get(p.id)?.duration != null) p.duration = prev.get(p.id)!.duration;
    const need = posts.filter((p) => p.duration == null && p.video).slice(0, 8);
    await Promise.all(need.map(async (p) => { p.duration = await videoSeconds(p.video!).catch(() => null); }));
  }
  // A post's first hours ride on its record once it is past the snapshot window: the marks
  // are read off its snapshots then, written into the post, and the snapshot rows dropped,
  // so station_hours only ever holds the posts of the last two days. Until then the live
  // table works the marks out from the rows on each read. A post already carrying them
  // keeps them (the API's answer never has them).
  const grown = posts.filter((p) => { const age = nowMs - Date.parse(p.createdAt); return Number.isFinite(age) && age > SNAPSHOT_MS; });
  // The first day's pulls (track, for the hover card lines) are folded in the same way.
  for (const p of grown) { const was = prev.get(p.id); if (was?.first) p.first = was.first; if (was?.track) p.track = was.track; }
  let folded: string[] = [];
  const fold = grown.filter((p) => !p.first);
  if (fold.length) {
    try {
      const { results } = await env.DB.prepare(`SELECT post_id, at, views, likes, comments, shares FROM station_hours WHERE provider = ? AND post_id IN (${fold.map(() => '?').join(',')}) ORDER BY at`).bind(provider, ...fold.map((p) => p.id)).all<Snap & { post_id: string }>();
      const byPost = new Map<string, Snap[]>();
      for (const { post_id, ...r } of results) (byPost.get(post_id) ?? byPost.set(post_id, []).get(post_id)!).push(r);
      for (const p of fold) {
        const snaps = byPost.get(p.id) ?? [];
        const marks: FirstHours = firstHours(p.createdAt, snaps); if (Object.keys(marks).length) p.first = marks;
        const track = firstDay(p.createdAt, snaps); if (track.length) p.track = track;
      }
      folded = [...byPost.keys()];
    } catch {}
  }
  // The views log for a surge on an older post (viewSurge, read in socialTab).
  for (const p of posts) {
    const at = provider === 'instagram' ? (p.deepAt ? Date.parse(p.deepAt) : NaN) : nowMs;
    p.vlog = logViews(prev.get(p.id)?.vlog, at, p.views);
  }
  const writes = posts.map(({ cover: _cover, coverAlt: _alt, video: _video, ...p }) =>
    env.DB.prepare(
      `INSERT INTO station_social (provider, post_id, data, fetched_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (provider, post_id) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at`,
    ).bind(provider, p.id, JSON.stringify(p), now),
  );
  for (let i = 0; i < writes.length; i += 50) await env.DB.batch(writes.slice(i, i + 50));
  // The hourly rows go only once the posts carrying their folded marks are saved, so a
  // failed write above never loses a post's first hours.
  if (folded.length) await env.DB.prepare(`DELETE FROM station_hours WHERE provider = ? AND post_id IN (${folded.map(() => '?').join(',')})`).bind(provider, ...folded).run().catch(() => {});
  // A post's first two days, one row per pull (station_hours), for the Views hover card.
  // Its own batch, best effort: a database without the table yet never fails the pull.
  const snaps = posts.filter((p) => { const age = nowMs - Date.parse(p.createdAt); return Number.isFinite(age) && age >= 0 && age <= SNAPSHOT_MS; })
    .map((p) => env.DB.prepare('INSERT OR IGNORE INTO station_hours (provider, post_id, at, views, likes, comments, shares) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(provider, p.id, now, p.views, p.likes, p.comments, p.shares));
  if (snaps.length) await env.DB.batch(snaps).catch(() => {});
  if (nudges.length) await saveNudges(env, nudges, now).catch(() => {});
  // Follower count for today, best effort: a missing scope or a hiccup never fails the pull.
  // A mark pull skips these (the hourly pull keeps them current).
  const done = { provider, posts: posts.length, ...(ctx.deep != null ? { deep: ctx.deep } : {}) };
  if (!extras) return done;
  try {
    const n = await followerCount(env, provider, token, ctx);
    if (n != null) await saveFollowers(env, provider, n);
  } catch {}
  // The Instagram username, when the login couldn't find it (Unified login lists no
  // account on the token; IG_ACCOUNT_ID fills the gap once set).
  if (provider === 'instagram' && !token.account && ctx.ig?.username) {
    try { await saveToken(env, { ...token, account: ctx.ig.username }); } catch {}
  }
  return done;
}

// TikTok needs the user.info.stats scope (a reconnect after adding it);
// Instagram gives it with instagram_basic; YouTube's is the subscriber count
// (none when the channel hides it).
async function followerCount(env: Env, provider: Provider, token: TokenRow, ctx: PullCtx = {}): Promise<number | null> {
  if (provider === 'youtube') return (ctx.yt ?? (await youtubeChannel(token.access_token))).subscribers;
  if (provider === 'tiktok') {
    const r = (await (await fetch(`${TT_USER}?fields=follower_count`, { headers: { Authorization: `Bearer ${token.access_token}` } })).json()) as { data?: { user?: { follower_count?: number } } };
    return n(r.data?.user?.follower_count);
  }
  const ig = ctx.ig ?? (await instagramAccount(env, token.access_token));
  const r = (await (await fetch(`${IG_GRAPH}/${IG_V}/${ig.id}?fields=followers_count&access_token=${token.access_token}`)).json()) as { followers_count?: number };
  return n(r.followers_count);
}

/* ---------- audience ---------- */
type AudMap = Record<string, number>;
type AudInsights = { data?: { total_value?: { breakdowns?: { dimension_keys?: string[]; results?: { dimension_values?: string[]; value?: number }[] }[] } }[]; error?: { message?: string } };
type OnlineInsights = { data?: { values?: { value?: Record<string, number> }[] }[]; error?: { message?: string } };
// Into the Station's "followers" records (one per day, Pacific time), next to
// the counts typed in by hand; the page charts them from there.
async function saveFollowers(env: Env, provider: Provider, count: number): Promise<void> {
  const date = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const id = `pulled_${date}`;
  const row = await env.DB.prepare('SELECT data FROM station_docs WHERE collection = ? AND id = ?').bind('followers', id).first<{ data: string }>();
  const data = { ...(row ? JSON.parse(row.data) : {}), date, [provider]: count, source: 'pulled' };
  await env.DB.prepare(
    `INSERT INTO station_docs (collection, id, data, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
  ).bind('followers', id, JSON.stringify(data), new Date().toISOString()).run();
}

// The hourly schedule: every pull lists the newest 60 on each platform and gives the first week's posts
// their per-post read; the Sunday 6am Pacific one (`weeklyPassNow` in social-parse.ts) reads every post in
// full. Instagram's per-post insights are the heavy part, so its hourly cost follows this week's posts,
// not all of them. The hourly pull's minute (UTC, same in Pacific). The cron fires every minute
// (wrangler.jsonc): at this minute it is the hourly pull, every other minute it only looks for posts
// reaching their 1, 6, 24 or 48 hour mark (`markPulls`).
export const PULL_MINUTE = 2;
// `note` goes into the run log. `weekly`: every post in full. `audience: false`: no audience (the button).
export type PullParams = { trigger: string; weekly?: boolean; only?: Provider[]; max?: number; note?: string };
const passText = (weekly?: boolean) => (weekly ? ', weekly' : '');

// The platforms to pull this minute so a post is read right at its hour marks
// (`marksDue`), whatever time it went up. A post is known from the pull that first
// saw it: the hourly one sees a new post within the hour, so by its 1 hour mark.
// One small query a minute: the posts of the last three days.
export async function markPulls(env: Env, minuteMs: number): Promise<PullParams[]> {
  const since = new Date(minuteMs - 3 * 86400_000).toISOString().slice(0, 10);
  const { results } = await env.DB.prepare("SELECT provider, post_id AS id, json_extract(data, '$.createdAt') AS createdAt FROM station_social WHERE substr(json_extract(data, '$.createdAt'), 1, 10) >= ? AND json_extract(data, '$.removed') IS NULL")
    .bind(since).all<{ provider: string; id: string; createdAt: string }>();
  return marksDue(results.filter((r) => (PROVIDERS as readonly string[]).includes(r.provider)), minuteMs - 60_000, minuteMs, LIGHT_POSTS).map((m) => ({
    trigger: 'mark',
    only: [m.provider as Provider],
    max: m.max,
    note: `${[...new Set(m.marks.map((x) => x.h))].map((h) => `${h}h`).join(', ')} mark, newest ${m.max}`,
  }));
}

/* ---------- what a pull noticed ---------- */
// Short lines the pull writes as it goes (collection `nudges`: {at, kind, text, plat,
// postId}): a new post, a post that crossed a reach tier, a Skip Win, email signups
// since the last pull. The Posts header shows the latest one; the weekly brief sees
// them all through /export. The newest 40 are kept.
const KEEP_NUDGES = 40;
async function saveNudges(env: Env, list: Nudge[], at: string): Promise<void> {
  const stamp = at.replace(/[-:.TZ]/g, '').slice(0, 14);
  const writes = list.map((x, i) =>
    env.DB.prepare(`INSERT OR REPLACE INTO station_docs (collection, id, data, updated_at) VALUES ('nudges', ?, ?, ?)`).bind(`n_${stamp}_${i}_${x.kind}`, JSON.stringify({ at, ...x }), at),
  );
  writes.push(env.DB.prepare(`DELETE FROM station_docs WHERE collection = 'nudges' AND id NOT IN (SELECT id FROM station_docs WHERE collection = 'nudges' ORDER BY id DESC LIMIT ${KEEP_NUDGES})`));
  await env.DB.batch(writes);
}
// Every platform in one go, without the Workflow (locally, or when the binding
// is missing).
export async function pullAll(env: Env, trigger: string, opts: PullOpts = {}): Promise<PullOutcome[]> {
  const started = new Date().toISOString();
  const out: PullOutcome[] = [];
  for (const p of PROVIDERS) {
    try {
      out.push(await pullOne(env, p, MAX_POSTS, true, opts));
    } catch (e) {
      out.push({ provider: p, error: String((e as Error).message || e).slice(0, 200) });
    }
  }
  // Posts kept in a Google Sheet (sheet.ts), for platforms with no API connection.
  try {
    out.push(await pullSheet(env));
  } catch (e) {
    out.push({ provider: 'sheet', error: String((e as Error).message || e).slice(0, 200) });
  }
  await logRun(env, 'social', summary(out).status, `${summary(out).text} (${trigger}${passText(opts.weekly)})`, started);
  return out;
}

export function summary(out: PullOutcome[]): { status: 'ok' | 'partial' | 'error'; text: string } {
  // Nothing to say about a source that isn't set up (no developer app, no Sheet).
  out = out.filter((o) => !(o.provider === 'sheet' && o.skipped) && o.skipped !== 'not configured');
  const parts = out.map((o) =>
    o.provider === 'sheet' && !o.error ? `sheet: ${o.posts} posts${o.notes?.length ? ` (${o.notes.length} note${o.notes.length === 1 ? '' : 's'}: ${o.notes.slice(0, 3).join(' ')}${o.notes.length > 3 ? ' ...' : ''})` : ''}` :
    o.error ? `${o.provider}: ${o.error}` : o.skipped ? `${o.provider}: ${o.skipped}` : `${o.provider}: ${o.posts} posts${o.deep != null && o.deep !== o.posts ? ` (${o.deep} in full)` : ''}`,
  );
  const errors = out.filter((o) => o.error).length;
  const pulled = out.filter((o) => o.posts != null).length;
  if (!out.length) return { status: 'ok', text: 'nothing connected yet' };
  return { status: errors === 0 ? 'ok' : pulled ? 'partial' : 'error', text: parts.join(', ') };
}

// The scheduled pull (hourly): one step per platform, each retried on its own,
// then the outcome written to the run log. Retries are few on purpose: the next
// hour's pull is the real retry, and a platform that is refusing calls must not
// get four times the calls in one hour.
export class SocialPullWorkflow extends WorkflowEntrypoint<Env, PullParams> {
  async run(event: WorkflowEvent<PullParams>, step: WorkflowStep): Promise<PullOutcome[]> {
    const started = new Date().toISOString();
    const only = event.payload?.only;
    const max = event.payload?.max ?? MAX_POSTS;
    const opts: PullOpts = { weekly: !!event.payload?.weekly };
    const out: PullOutcome[] = [];
    for (const p of only ?? PROVIDERS) {
      try {
        out.push(await step.do(`pull ${p}`, { retries: { limit: 1, delay: '2 minutes', backoff: 'constant' }, timeout: '3 minutes' }, () => pullOne(this.env, p, max, !only, opts)));
      } catch (e) {
        out.push({ provider: p, error: String((e as Error).message || e).slice(0, 200) });
      }
    }
    // A mark pull: just the platform, then the log line ("tiktok: 4 posts (mark, 24h mark, newest 4)").
    if (only) {
      await step.do('log the run', () => logRun(this.env, 'social', summary(out).status, `${summary(out).text} (${event.payload.trigger}, ${event.payload.note ?? ''})`, started));
      return out;
    }
    try {
      out.push(await step.do('read the sheet', { retries: { limit: 1, delay: '1 minute', backoff: 'constant' }, timeout: '2 minutes' }, () => pullSheet(this.env)));
    } catch (e) {
      out.push({ provider: 'sheet', error: String((e as Error).message || e).slice(0, 200) });
    }
    await step.do('log the run', () => logRun(this.env, 'social', summary(out).status, `${summary(out).text} (${event.payload?.trigger ?? 'schedule'}${passText(opts.weekly)})`, started));
    return out;
  }
}

/* ---------- what the page reads ---------- */

export async function logRun(env: Env, kind: string, status: 'ok' | 'partial' | 'error', detail: string, startedAt?: string): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare('INSERT INTO station_runs (kind, started_at, finished_at, status, detail) VALUES (?, ?, ?, ?, ?)').bind(kind, startedAt ?? now, now, status, detail.slice(0, 400)).run();
  // Keep the log short.
  await env.DB.prepare('DELETE FROM station_runs WHERE id NOT IN (SELECT id FROM station_runs ORDER BY started_at DESC LIMIT 200)').run();
}

export type Sources = {
  connections: Record<Provider, { configured: boolean; connected: boolean; account: string | null; expiresAt: string | null; updatedAt: string | null }>;
  runs: { kind: string; startedAt: string; finishedAt: string | null; status: string; detail: string | null }[];
  sheet: boolean; // posts are read from a Google Sheet (SHEET_ID set, sheet.ts)
};

export async function sources(env: Env): Promise<Sources> {
  const [tokens, runs] = await Promise.all([
    env.DB.prepare('SELECT provider, account, expires_at, updated_at FROM station_tokens').all<{ provider: Provider; account: string | null; expires_at: string | null; updated_at: string }>(),
    env.DB.prepare('SELECT kind, started_at, finished_at, status, detail FROM station_runs ORDER BY started_at DESC LIMIT 12').all<{ kind: string; started_at: string; finished_at: string | null; status: string; detail: string | null }>(),
  ]);
  const byP = new Map(tokens.results.map((t) => [t.provider, t]));
  const connections = Object.fromEntries(
    PROVIDERS.map((p) => {
      const t = byP.get(p);
      return [p, { configured: configured(env, p), connected: !!t, account: t?.account ?? null, expiresAt: t?.expires_at ?? null, updatedAt: t?.updated_at ?? null }];
    }),
  ) as Sources['connections'];
  return { connections, runs: runs.results.map((r) => ({ kind: r.kind, startedAt: r.started_at, finishedAt: r.finished_at, status: r.status, detail: r.detail })), sheet: sheetConfigured(env) };
}

// The pulled posts as a table (header row, then rows), read by the page
// through /api/station/live.
// "first hours" is the views at 1, 6, 24 and 48 hours after the post went up, as JSON
// ({"1":120,"6":410}), from the hourly snapshots; empty for posts older than the snapshots.
// "first day" is every pull in the first 24 hours as JSON, [[minutes, views, likes, comments, shares], ...].
// "removed" is when a pull first found the post deleted on the app (vanishedPosts), else empty.
// "surge" is a post a week or more old taking off again, as JSON ({"perDay":240,"usual":3}), else empty (viewSurge).
const surgeCell = (p: SocialPost, nowMs: number) => { const v = viewSurge(p.createdAt, p.vlog, p.first, nowMs); return v ? JSON.stringify(v) : ''; };
export const SOCIAL_COLUMNS = ['provider', 'post id', 'post url', 'caption', 'posted at', 'views', 'likes', 'comments', 'shares', 'saves', 'reach', 'length (s)', 'type', 'fetched at', 'thumb', 'avg watch (s)', 'skip rate', 'new followers', 'first hours', 'first day', 'avg % watched', 'subscribers lost', 'engaged views', 'skip from', 'surge', 'still 5s', 'removed'];
export async function socialTab(env: Env): Promise<{ values: string[][]; at: string } | null> {
  const [{ results }, hours] = await Promise.all([
    env.DB.prepare(
      `SELECT s.provider, s.data, s.fetched_at, t.post_id IS NOT NULL AS thumb FROM station_social s
       LEFT JOIN station_thumbs t ON t.provider = s.provider AND t.post_id = s.post_id AND t.mime != 'none' ORDER BY s.fetched_at DESC`,
    ).all<{ provider: string; data: string; fetched_at: string; thumb: number }>(),
    // best effort: without the table yet (migration 0008 not applied) there are just no first hours
    env.DB.prepare('SELECT provider, post_id, at, views, likes, comments, shares FROM station_hours ORDER BY at').all<Snap & { provider: string; post_id: string }>().catch(() => ({ results: [] as (Snap & { provider: string; post_id: string })[] })),
  ]);
  if (!results.length) return null;
  const snaps = new Map<string, Snap[]>();
  for (const { provider, post_id, ...h } of hours.results) { const k = `${provider}:${post_id}`; (snaps.get(k) ?? snaps.set(k, []).get(k)!).push(h); }
  const s = (v: unknown) => (v == null ? '' : String(v));
  const nowMs = Date.now();
  const rows = results.map((r) => {
    const p = JSON.parse(r.data) as SocialPost;
    const own = snaps.get(`${r.provider}:${p.id}`) ?? [];
    const first = p.first ?? firstHours(p.createdAt, own);
    const track = p.track ?? firstDay(p.createdAt, own);
    return [r.provider, p.id, p.url, p.caption, p.createdAt, s(p.views), s(p.likes), s(p.comments), s(p.shares), s(p.saves), s(p.reach), s(p.duration), p.type, r.fetched_at, r.thumb ? '1' : '', s(p.avgWatch), s(p.skipRate), s(p.follows), Object.keys(first).length ? JSON.stringify(first) : '', track.length ? JSON.stringify(track) : '', s(p.avgPct), s(p.unfollows), s(p.engaged), p.skipFrom ?? '', surgeCell(p, nowMs), s(p.ret5), p.removed ?? ''];
  });
  return { values: [SOCIAL_COLUMNS, ...rows], at: results[0].fetched_at };
}
