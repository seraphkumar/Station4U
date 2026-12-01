// Posts from a Google Sheet, for anyone without developer app approval from
// TikTok, Meta or Google. The owner keeps one row per post in a Sheet (the
// template is sheet-template.csv at the repo root), shares it as "Anyone with
// the link: Viewer", and puts its ID in SHEET_ID (wrangler.jsonc vars). Every
// hourly pull, and the Pull now button, reads the Sheet's first tab as CSV and
// stores each row the same way an API pull would (station_social), so the
// Posts tab, the export and the MCP tools need nothing else.
//
// A platform that is connected through its API is left to the API: its rows in
// the Sheet are skipped. A row taken out of the Sheet is taken out of the
// Station on the next read. Parsing is pure (parseSheet in
// sheet-parse.ts, tested); only pullSheet here touches the network and D1.

import { logViews, type SocialPost } from './social-parse';
import { saveCovers, PROVIDERS } from './social';
import { parseSheet } from './sheet-parse';
import { readHooks } from './hook-read';

const MAX_CSV = 5_000_000;

export type SheetOutcome = { provider: 'sheet'; posts?: number; deep?: number; skipped?: string; error?: string; notes?: string[] };

export const sheetConfigured = (env: Env) => !!sheetUrl(env);
// SHEET_ID takes the Sheet's bare ID, its whole link (from Share, Copy link, or the address bar), or a
// "Publish to web" CSV link (File > Share > Publish to web, the /d/e/... kind).
// SHEET_CSV_URL is for the local preview only (STATION_DEV=1): any CSV address,
// so the reader can be tried without a real Sheet.
function sheetUrl(env: Env): string | null {
  if (env.STATION_DEV === '1' && env.SHEET_CSV_URL) return String(env.SHEET_CSV_URL);
  const raw = String(env.SHEET_ID ?? '').trim();
  if (!raw) return null;
  const pub = raw.match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/e\/[A-Za-z0-9_-]{20,}\/pub\b/);
  if (pub) { const u = new URL(raw); u.searchParams.set('output', 'csv'); return u.toString(); }
  const m = raw.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
  const id = m ? m[1] : raw;
  if (!/^[A-Za-z0-9_-]{20,}$/.test(id)) return null;
  // Which tab: SHEET_GID when set, else the tab the pasted link points at (gid= in the
  // address), else the first tab. A Sheet made by importing a file has no tab numbered 0,
  // so no tab is named unless one was given.
  const gid = /^\d+$/.test(String(env.SHEET_GID ?? '').trim()) ? String(env.SHEET_GID).trim() : raw.match(/[#?&]gid=(\d+)/)?.[1];
  return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv${gid ? `&gid=${gid}` : ''}`;
}

/* ---------- the pull ---------- */

export async function pullSheet(env: Env): Promise<SheetOutcome> {
  const from = sheetUrl(env);
  if (!from) return { provider: 'sheet', skipped: 'no SHEET_ID' };
  const res = await fetch(from, { redirect: 'follow' });
  const type = res.headers.get('Content-Type') ?? '';
  // Google answers 401 (or its sign-in page) for a Sheet that isn't shared by link, 400 for
  // a tab that doesn't exist, 404 for a wrong ID.
  if (!res.ok || !/csv|text\/plain/.test(type)) {
    const why = res.status === 404 ? 'Sheet not found: check SHEET_ID'
      : res.status === 400 ? 'That tab was not found in the Sheet: check SHEET_GID, or leave it blank for the first tab'
      : 'Could not read the Sheet: set sharing to "Anyone with the link: Viewer"';
    return { provider: 'sheet', error: why };
  }
  const csv = await res.text();
  if (csv.length > MAX_CSV) return { provider: 'sheet', error: 'The Sheet is too big (over 5 MB as CSV)' };
  const { posts, notes, header } = parseSheet(csv, env.TIME_ZONE || 'America/Los_Angeles');
  if (!header) return { provider: 'sheet', error: notes[0] };

  // A platform connected through its API keeps its API numbers.
  const { results: tokens } = await env.DB.prepare('SELECT provider FROM station_tokens').all<{ provider: string }>();
  const viaApi = new Set(tokens.map((t) => t.provider));
  const now = new Date().toISOString(), nowMs = Date.parse(now);
  let saved = 0;
  for (const provider of PROVIDERS) {
    if (viaApi.has(provider)) { if (posts.some((p) => p.provider === provider)) notes.push(`${provider} is connected through its API, so its rows in the Sheet were skipped.`); continue; }
    const mine = posts.filter((p) => p.provider === provider);
    const prevRows = await env.DB.prepare('SELECT post_id, data FROM station_social WHERE provider = ?').bind(provider).all<{ post_id: string; data: string }>();
    const prev = new Map(prevRows.results.map((r) => [r.post_id, JSON.parse(r.data) as SocialPost & { from?: string }]));
    // TikTok may share a post's cover without a login (its oEmbed answer). Best effort: asked
    // for posts with no cover yet, a dozen a pull; a post it gives none for is marked and
    // asked about again a week later, like any cover that could not be kept.
    if (provider === 'tiktok') {
      const { results: thumbs } = await env.DB.prepare('SELECT post_id, mime, fetched_at FROM station_thumbs WHERE provider = ?').bind(provider).all<{ post_id: string; mime: string; fetched_at: string }>();
      const settled = new Set(thumbs.filter((t) => t.mime !== 'none' || nowMs - Date.parse(t.fetched_at) < 7 * 86400_000).map((t) => t.post_id));
      await Promise.all(mine.filter((p) => !p.cover && !settled.has(p.id)).slice(0, 12).map(async (p) => {
        try {
          const o = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(p.url)}`);
          const thumb = o.ok ? ((await o.json()) as { thumbnail_url?: string }).thumbnail_url : null;
          if (thumb && /^https:\/\//.test(thumb)) { p.cover = thumb; return; }
        } catch {}
        await env.DB.prepare(
          `INSERT INTO station_thumbs (provider, post_id, mime, data, fetched_at) VALUES (?, ?, 'none', ?, ?)
           ON CONFLICT (provider, post_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, fetched_at = excluded.fetched_at`,
        ).bind(provider, p.id, new ArrayBuffer(0), now).run().catch(() => {});
      }));
    }
    await saveCovers(env, provider, mine, now);
    await readHooks(env, provider, mine);
    const writes = mine.map(({ cover: _c, coverAlt: _a, provider: _p, ...p }) => {
      // The log of views over time carries on from the last read, for the Surge tag.
      const post = { ...p, vlog: logViews(prev.get(p.id)?.vlog, nowMs, p.views) };
      return env.DB.prepare(
        `INSERT INTO station_social (provider, post_id, data, fetched_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (provider, post_id) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at`,
      ).bind(provider, p.id, JSON.stringify(post), now);
    });
    // Rows that came from the Sheet before and are no longer on it.
    const keep = new Set(mine.map((p) => p.id));
    const gone = [...prev.entries()].filter(([pid, p]) => p.from === 'sheet' && !keep.has(pid)).map(([pid]) => pid);
    for (const pid of gone) writes.push(env.DB.prepare('DELETE FROM station_social WHERE provider = ? AND post_id = ?').bind(provider, pid));
    for (let i = 0; i < writes.length; i += 50) await env.DB.batch(writes.slice(i, i + 50));
    saved += mine.length;
  }
  return { provider: 'sheet', posts: saved, ...(notes.length ? { notes: notes.slice(0, 20) } : {}) };
}
