// Terms of Service and Privacy Policy at /terms and /privacy. TikTok's and
// Meta's developer apps ask for both links before they approve an app. Plain
// pages, served by the Worker, no scripts. The owner's name and contact email
// come from wrangler.jsonc (OWNER_NAME, CONTACT_EMAIL). This is a plain-words
// starting point, not legal advice: read it and change what doesn't fit.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const page = (title: string, name: string, body: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · ${name}</title>
<style>
:root{color-scheme:light dark;--bg:#fff;--ink:#111;--ink2:#595959}
@media (prefers-color-scheme:dark){:root{--bg:#000;--ink:#f2f2f2;--ink2:#a6a6a6}}
html{background:var(--bg)}
body{margin:0;padding:48px 16px 64px;font:16px/1.55 "Helvetica Neue",Helvetica,Arial,sans-serif;color:var(--ink)}
main{max-width:640px;margin:0 auto}
h1{font-size:28px;font-weight:500;letter-spacing:-.01em;margin:0 0 28px}
h2{font-size:17px;font-weight:600;margin:32px 0 6px}
p,li{margin:0 0 10px}
a{color:inherit}
</style>
</head>
<body><main>
<h1>${title}</h1>
${body}
</main></body>
</html>`;

export function legalPage(pathname: string, env: Env): Response | null {
  if (pathname !== '/privacy' && pathname !== '/terms') return null;
  const station = esc(env.STATION_NAME || 'Station');
  const owner = esc(env.OWNER_NAME || 'its owner');
  const mail = esc(env.CONTACT_EMAIL || '');
  const contact = mail ? `email <a href="mailto:${mail}">${mail}</a>` : 'contact the owner';
  const html =
    pathname === '/privacy'
      ? page('Privacy Policy', station, `
<p>${station} is a private dashboard that only ${owner} uses. It has no public pages besides this one and the terms, no ads and no trackers.</p>
<h2>Connected accounts</h2>
<p>${station} connects to ${owner}'s own TikTok, Instagram and YouTube accounts through their official login, with the owner's permission, to read the profile name, the posts and their counts (such as views, likes, comments and shares). The access keys are stored on the site's own database and used only to read those numbers. Nothing is posted to any account.</p>
<h2>Sharing</h2>
<p>This information is not sold or shared. It is kept on Cloudflare, which hosts the site.</p>
<h2>Your choices</h2>
<p>The owner can disconnect any account from ${station} at any time, which deletes the stored keys. To ask about anything here, ${contact}.</p>`)
      : page('Terms of Service', station, `
<p>${station} is a private tool run by ${owner} for their own use. There are no accounts to create and nothing to buy.</p>
<h2>Use</h2>
<p>Only ${owner} may sign in. The numbers shown come from the owner's own TikTok, Instagram and YouTube accounts and are provided as they are, with no promise that they are complete or current.</p>
<h2>Contact</h2>
<p>Questions: ${contact}.</p>`);
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" } });
}
