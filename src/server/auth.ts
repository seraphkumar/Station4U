// The Station's own login: one password, kept as the secret STATION_PASSWORD
// (`wrangler secret put STATION_PASSWORD`). A right password sets a cookie
// signed with MCP_SECRET, good for 30 days; changing either secret signs every
// browser out. No accounts, no database rows.
//
// Cloudflare Access still works in front of the Station for anyone who sets it
// up (ACCESS_TEAM and ACCESS_AUD, checked in station.ts); the password is the
// way in that needs no extra setup.

const COOKIE = 'station_session';
const SESSION_DAYS = 30;
// Wrong passwords from one address: 8 in 10 minutes, then a wait. Counted in memory,
// which is enough to slow a guesser down on one Worker instance; the password
// should still be long (the setup guide asks for 12 characters or more).
const MAX_TRIES = 8;
const TRY_WINDOW_MS = 10 * 60_000;
const tries = new Map<string, { n: number; since: number }>();

const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

const enc = (s: string) => new TextEncoder().encode(s);
const b64u = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const key = (secret: string) => crypto.subtle.importKey('raw', enc(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

// Both sides are hashed first, so the comparison takes the same time whatever was typed.
async function samePassword(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', enc(given)), crypto.subtle.digest('SHA-256', enc(expected))]);
  return crypto.subtle.timingSafeEqual(a, b);
}

export const loginConfigured = (env: Env) => !!(env.STATION_PASSWORD && env.MCP_SECRET);

async function sessionCookie(env: Env, secure: boolean): Promise<string> {
  const body = b64u(enc(JSON.stringify({ t: 'session', exp: Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400 })));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await key(env.MCP_SECRET!), enc(body)));
  return `${COOKIE}=${body}.${b64u(sig)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}`;
}

// True when the request carries a session cookie this Station signed and it hasn't run out.
export async function signedIn(request: Request, env: Env): Promise<boolean> {
  if (!loginConfigured(env)) return false;
  const m = (request.headers.get('Cookie') ?? '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return false;
  const [body, sig] = m[1].split('.');
  if (!body || !sig) return false;
  try {
    if (!(await crypto.subtle.verify('HMAC', await key(env.MCP_SECRET!), unb64u(sig), enc(body)))) return false;
    const c = JSON.parse(new TextDecoder().decode(unb64u(body))) as { t?: string; exp?: number };
    return c.t === 'session' && typeof c.exp === 'number' && c.exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

// Where to go after signing in: only a path on this Station, never another site.
const safeNext = (v: string | null) => (v && /^\/(?!\/)[^\\\s]*$/.test(v) ? v.slice(0, 3000) : '/station');

export const loginRedirect = (url: URL) => Response.redirect(`${url.origin}/login?next=${encodeURIComponent(url.pathname + url.search)}`, 302);

// GET /login shows the form, POST checks the password, /logout forgets the cookie.
export async function handleLogin(request: Request, env: Env, url: URL): Promise<Response> {
  const name = env.STATION_NAME || 'Station';
  if (url.pathname === '/logout') {
    return new Response(null, { status: 302, headers: { ...HEADERS, Location: '/login', 'Set-Cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` } });
  }
  if (!loginConfigured(env)) {
    return page(503, name, `<p>This Station has no password yet.</p><p class="muted">Set the secrets STATION_PASSWORD and MCP_SECRET (SETUP.md, step "Secrets"), then load this page again.</p>`);
  }
  if (request.method === 'GET') {
    if (await signedIn(request, env)) return Response.redirect(url.origin + safeNext(url.searchParams.get('next')), 302);
    return page(200, name, form(safeNext(url.searchParams.get('next')), ''));
  }
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: HEADERS });
  // A form posted from another site is refused.
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return new Response('Not available.', { status: 403, headers: HEADERS });
  const ip = request.headers.get('CF-Connecting-IP') ?? 'none';
  const now = Date.now();
  const seen = tries.get(ip);
  if (seen && now - seen.since > TRY_WINDOW_MS) tries.delete(ip);
  const count = tries.get(ip)?.n ?? 0;
  const q = new URLSearchParams((await request.text()).slice(0, 5000));
  const next = safeNext(q.get('next'));
  if (count >= MAX_TRIES) return page(429, name, form(next, 'Too many tries. Wait 10 minutes.'));
  if (!(await samePassword(q.get('password') ?? '', env.STATION_PASSWORD!))) {
    tries.set(ip, { n: count + 1, since: tries.get(ip)?.since ?? now });
    return page(401, name, form(next, 'That password is not right.'));
  }
  tries.delete(ip);
  return new Response(null, { status: 302, headers: { ...HEADERS, Location: next, 'Set-Cookie': await sessionCookie(env, url.protocol === 'https:') } });
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const form = (next: string, error: string) =>
  `<form method="post" action="/login"><input type="hidden" name="next" value="${esc(next)}">
<label for="pw">Password</label>
<input id="pw" name="password" type="password" autocomplete="current-password" autofocus required>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}
<button type="submit">Sign in</button></form>`;

function page(status: number, name: string, body: string): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="color-scheme" content="light dark">
<title>${esc(name)}</title>
<link rel="icon" href="/station/favicon.svg" type="image/svg+xml">
<style>
:root{color-scheme:light dark;--bg:#f2f2f6;--card:#fff;--ink:#1c1c1e;--ink2:#5c5c63;--line:#d6d6db;--blue:#0088ff;--red:#c4281c}
@media (prefers-color-scheme:dark){:root{--bg:#1c1c1e;--card:#2c2c2e;--ink:#f5f5f7;--ink2:#a9a9b2;--line:#48484d;--red:#ff6961}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font:17px/1.4 -apple-system,BlinkMacSystemFont,"Helvetica Neue",Helvetica,Arial,sans-serif;padding:16px}
main{width:100%;max-width:340px;background:var(--card);border-radius:22px;padding:28px 24px}
h1{font-size:22px;margin:0 0 20px;font-weight:600}
label{display:block;font-size:15px;color:var(--ink2);margin-bottom:6px}
input[type=password]{width:100%;min-height:44px;padding:8px 12px;font:inherit;color:inherit;background:transparent;border:1px solid var(--line);border-radius:12px}
input[type=password]:focus-visible,button:focus-visible{outline:3px solid color-mix(in srgb,var(--blue) 55%,transparent);outline-offset:2px}
button{width:100%;min-height:44px;margin-top:16px;font:inherit;font-weight:600;color:#fff;background:var(--blue);border:0;border-radius:999px;cursor:pointer}
p{margin:0 0 10px}.muted{color:var(--ink2);font-size:15px}.err{color:var(--red);font-size:15px;margin:10px 0 0}
</style>
</head>
<body><main><h1>${esc(name)}</h1>${body}</main></body>
</html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', ...HEADERS } });
}

// A script's way in to GET /api/station/export: the optional secret STATS_TOKEN as a Bearer header.
export async function tokenOk(request: Request, env: Env): Promise<boolean> {
  const given = request.headers.get('Authorization')?.replace(/^Bearer /i, '') ?? '';
  if (!env.STATS_TOKEN || !given) return false;
  return samePassword(given, env.STATS_TOKEN);
}
