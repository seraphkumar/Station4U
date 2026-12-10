import { handleStationApi, handleStationPage } from './server/station';
import { PULL_MINUTE, markPulls, pullAll, pullOne, logRun, summary } from './server/social';
import { weeklyPassNow } from './server/social-parse';
import { legalPage } from './server/legal';
import { handleMcp, wellKnown } from './server/mcp';
import { handleLogin } from './server/auth';

// The scheduled pull runs as a Workflow (wrangler.jsonc "workflows").
export { SocialPullWorkflow } from './server/social';

const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
};

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    // Where Claude finds the Station's MCP login (src/server/mcp.ts).
    if (pathname.startsWith('/.well-known/oauth-')) { const r = wellKnown(url); if (r) return r; }
    // The MCP server's short address; /api/station/mcp is the same thing.
    if (pathname === '/mcp') return handleMcp(request, env, url, '');
    // The password login (src/server/auth.ts).
    if (pathname === '/login' || pathname === '/logout') return handleLogin(request, env, url);
    if (pathname.startsWith('/api/station')) return handleStationApi(request, env, url);
    if (pathname === '/') return Response.redirect(`${url.origin}/station`, 302);
    if (pathname === '/station' || pathname.startsWith('/station/') || pathname === '/manifest.webmanifest') {
      return handleStationPage(request, env, url);
    }

    // Terms and privacy (TikTok's and Meta's developer apps ask for both links).
    const legal = legalPage(pathname, env);
    if (legal) return secured(legal);

    return secured(new Response('Not found.', { status: 404, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } }));
  },

  // The pulls. The cron fires every minute (wrangler.jsonc). At PULL_MINUTE past the
  // hour it is the hourly pull of everything (each connected app, then the Google
  // Sheet); any other minute, only the apps with a post at its 1, 6, 24 or 48 hour
  // mark right now (markPulls), so each post is read at its own marks.
  async scheduled(event, env, ctx): Promise<void> {
    if (env.DEMO === '1') return; // the demo has sample data only
    const at = new Date(Math.floor(event.scheduledTime / 60_000) * 60_000);
    if (at.getUTCMinutes() !== PULL_MINUTE) {
      ctx.waitUntil(
        (async () => {
          for (const params of await markPulls(env, at.getTime())) {
            if (env.SOCIAL_PULL) await env.SOCIAL_PULL.create({ params });
            else {
              const started = new Date().toISOString();
              const out = [await pullOne(env, params.only![0], params.max, false).catch((e) => ({ provider: params.only![0], error: String((e as Error).message || e).slice(0, 200) }))];
              await logRun(env, 'social', summary(out).status, `${summary(out).text} (mark, ${params.note})`, started);
            }
          }
        })().catch(() => {}),
      );
      return;
    }
    const weekly = weeklyPassNow(at);
    ctx.waitUntil(
      (async () => {
        try {
          if (env.SOCIAL_PULL) await env.SOCIAL_PULL.create({ params: { trigger: 'schedule', weekly } });
          else await pullAll(env, 'schedule', { weekly });
        } catch (err) { console.error('pull failed to start', err); }
      })(),
    );
  },
} satisfies ExportedHandler<Env>;

function secured(response: Response): Response {
  const res = new Response(response.body, response);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) if (!res.headers.has(name)) res.headers.set(name, value);
  return res;
}
