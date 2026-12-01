// The Google Sheet's rows turned into posts: pure functions, no fetch and no D1,
// so they are tested with plain text (sheet-parse.test.ts, `npm test`).
// The pull that uses them is sheet.ts.

import type { SocialPost } from './social-parse';

export type Provider = 'tiktok' | 'instagram' | 'youtube';

const MAX_ROWS = 2000;

export type SheetPost = SocialPost & { provider: Provider };
/* ---------- CSV ---------- */

// RFC 4180: quoted cells may hold commas, line breaks and doubled quotes.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      rows.push(row); row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/* ---------- one row to one post ---------- */

// Column names are matched loosely: case, spaces and punctuation don't matter, and a
// few other spellings are accepted, so a renamed header doesn't empty the Station.
const COLUMNS: Record<string, string[]> = {
  platform: ['platform', 'app'],
  link: ['link', 'url', 'postlink', 'posturl'],
  posted: ['posted', 'date', 'postedat', 'dateposted', 'posteddate'],
  time: ['time', 'postedtime'],
  caption: ['caption', 'description'],
  hook: ['hook', 'textonscreen', 'title'],
  views: ['views', 'plays'],
  likes: ['likes'],
  comments: ['comments'],
  shares: ['shares'],
  saves: ['saves', 'favorites', 'favourites'],
  skip: ['skiprate', 'skip', 'skipratepercent', 'goneby003'],
  ret5: ['stillwatchingat005', 'stillwatching', 'retentionat5s', 'ret5', 'retention'],
  avgWatch: ['avgwatch', 'avgwatchs', 'averagewatchtime', 'avgwatchtime', 'avgwatchseconds'],
  length: ['length', 'lengths', 'duration', 'lengthseconds', 'videolength'],
  follows: ['newfollowers', 'follows', 'followers'],
  cover: ['cover', 'coverimage', 'thumbnail', 'coverlink'],
};
const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]/g, '');

// "1,234", "12.5K", "1.2M", "45%", "45.2 %": a number, or null for a blank or anything else.
export function num(v: string | undefined): number | null {
  const s = String(v ?? '').trim().replace(/[,\s%]/g, '');
  if (!s) return null;
  const m = s.match(/^(-?\d+(?:\.\d+)?)([kmb])?$/i);
  if (!m) return null;
  const mult = { k: 1e3, m: 1e6, b: 1e9 }[(m[2] ?? '').toLowerCase()] ?? 1;
  return Math.round(parseFloat(m[1]) * mult * 100) / 100;
}

// A share of viewers, 0 to 100: "38", "38%" or "38.5 %". A bare fraction ("0.38", how a
// Sheet stores a percent) is read as 38: no real skip rate is under 1%. Out of range is null.
export function pct(v: string | undefined): number | null {
  const raw = String(v ?? '').trim(), n = num(raw);
  if (n == null) return null;
  const p = !raw.includes('%') && n > 0 && n < 1 ? Math.round(n * 1000) / 10 : n;
  return p >= 0 && p <= 100 ? p : null;
}

// A length typed as seconds ("23"), or as minutes and seconds ("0:23", "1:05").
export function seconds(v: string | undefined): number | null {
  const s = String(v ?? '').trim();
  const m = s.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (m) return m[3] != null ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
  return num(s.replace(/s(ec(onds?)?)?$/i, ''));
}

// Which app a row is for, and the post's own id, both read off its link.
export function linkInfo(link: string): { provider: Provider; id: string; photo?: boolean } | null {
  let u: URL;
  try { u = new URL(link.trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.replace(/^www\.|^m\./, '');
  if (host.endsWith('tiktok.com')) {
    const m = u.pathname.match(/\/(video|photo)\/(\d+)/);
    return m ? { provider: 'tiktok', id: m[2], photo: m[1] === 'photo' } : null;
  }
  if (host.endsWith('instagram.com')) {
    const m = u.pathname.match(/\/(?:reels?|p|tv)\/([A-Za-z0-9_-]+)/);
    return m ? { provider: 'instagram', id: m[1] } : null;
  }
  if (host === 'youtu.be') {
    const id = u.pathname.slice(1).split('/')[0];
    return /^[A-Za-z0-9_-]{6,}$/.test(id) ? { provider: 'youtube', id } : null;
  }
  if (host.endsWith('youtube.com')) {
    const id = u.pathname.match(/\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{6,})/)?.[1] ?? u.searchParams.get('v') ?? '';
    return /^[A-Za-z0-9_-]{6,}$/.test(id) ? { provider: 'youtube', id } : null;
  }
  return null;
}
const PLATFORM: Record<string, Provider> = { tiktok: 'tiktok', tt: 'tiktok', instagram: 'instagram', ig: 'instagram', insta: 'instagram', reels: 'instagram', youtube: 'youtube', yt: 'youtube', shorts: 'youtube', youtubeshorts: 'youtube' };

// A date as the Sheet shows it (2026-11-21, 11/21/2026, 28/11/2026, 21 Nov 2026, with or without a
// time) plus an optional time cell, read as a clock time in `zone`. Blank time is noon,
// so the date never slips a day in either direction.
export function when(date: string, time: string, zone: string): string | null {
  const text = `${date} ${time}`.trim();
  if (!text) return null;
  let y = 0, mo = 0, d = 0;
  let m = text.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = text.match(/(\d{1,2})[\/.](\d{1,2})[\/.](\d{2,4})/))) {
    [mo, d, y] = [+m[1], +m[2], +m[3] < 100 ? 2000 + +m[3] : +m[3]];
    // 28/11/2026 can only be day first; 03/04/2026 is read month first (write 2026-04-03 to be sure).
    if (mo > 12 && d <= 12) [mo, d] = [d, mo];
  }
  else {
    const t = Date.parse(date);
    if (!Number.isFinite(t)) return null;
    const x = new Date(t);
    [y, mo, d] = [x.getFullYear(), x.getMonth() + 1, x.getDate()];
  }
  if (!(y > 2000 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
  let h = 12, min = 0;
  const rest = text.replace(m ? m[0] : '', ' ');
  const tm = rest.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?\.?m?\.?/i) ?? rest.match(/\b(\d{1,2})()\s*([ap])\.?m\.?/i);
  if (tm) {
    h = +tm[1]; min = +(tm[2] || 0);
    const ap = (tm[3] ?? '').toLowerCase();
    if (ap === 'p' && h < 12) h += 12;
    if (ap === 'a' && h === 12) h = 0;
    if (h > 23 || min > 59) { h = 12; min = 0; }
  }
  // The clock time in `zone` as a moment: start from the same digits in UTC, then take
  // off the zone's offset at that moment (looked up twice, for days when the clocks change).
  const wall = Date.UTC(y, mo - 1, d, h, min);
  const offset = (at: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(at)).map((x) => [x.type, +x.value]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - at;
  };
  let at = wall;
  try { at = wall - offset(wall); at = wall - offset(at); } catch { return null; }
  return new Date(at).toISOString();
}

// The whole Sheet to posts. `notes` says, in plain words, which rows were left out and why.
export function parseSheet(csv: string, zone = 'America/Los_Angeles'): { posts: SheetPost[]; notes: string[]; header: boolean } {
  // Each row keeps its number in the Sheet, so a note names the row the owner sees.
  const rows = parseCsv(csv).map((r, i) => ({ r, line: i + 1 })).filter((x) => x.r.some((c) => c.trim() !== ''));
  const notes: string[] = [];
  // The header is the first row that names a link column.
  const headAt = rows.findIndex((x) => x.r.some((c) => COLUMNS.link.includes(norm(c))));
  if (headAt < 0) return { posts: [], notes: ['No header row with a "Link" column was found.'], header: false };
  const head = rows[headAt].r.map(norm);
  const col = (name: string) => head.findIndex((h) => COLUMNS[name].includes(h));
  const at = Object.fromEntries(Object.keys(COLUMNS).map((k) => [k, col(k)])) as Record<string, number>;
  const posts: SheetPost[] = [];
  const seen = new Set<string>();
  for (let i = headAt + 1; i < rows.length && posts.length < MAX_ROWS; i++) {
    const { r, line } = rows[i];
    const get = (k: string) => (at[k] >= 0 ? (r[at[k]] ?? '').trim() : '');
    const link = get('link');
    if (!link) { notes.push(`Row ${line}: no link, left out.`); continue; }
    const info = linkInfo(link);
    if (!info) { notes.push(`Row ${line}: the link is not a TikTok, Instagram or YouTube post link, left out.`); continue; }
    const named = PLATFORM[norm(get('platform'))];
    if (named && named !== info.provider) notes.push(`Row ${line}: the Platform cell says ${get('platform')} but the link is ${info.provider}; the link wins.`);
    const createdAt = when(get('posted'), get('time'), zone);
    if (!createdAt) { notes.push(`Row ${line}: no date it could read in "Posted", left out.`); continue; }
    const key = `${info.provider}:${info.id}`;
    if (seen.has(key)) { notes.push(`Row ${line}: the same post is already on an earlier row, left out.`); continue; }
    seen.add(key);
    const skip = pct(get('skip')), ret5 = pct(get('ret5'));
    // A photo post has no length (0 marks it); for a video a 0 is a blank, not a length.
    const duration = info.photo ? 0 : seconds(get('length')) || null;
    const cover = get('cover');
    // The hook (text on screen) leads the caption, so the Station titles the post with it.
    const caption = [get('hook'), get('caption')].filter(Boolean).join('\n');
    posts.push({
      provider: info.provider, from: 'sheet', id: info.id, url: link, caption, createdAt,
      views: num(get('views')), likes: num(get('likes')), comments: num(get('comments')), shares: num(get('shares')), saves: num(get('saves')),
      reach: null, duration,
      ...(num(get('avgWatch')) != null ? { avgWatch: num(get('avgWatch')) } : {}),
      ...(skip != null ? { skipRate: skip } : {}),
      ...(ret5 != null ? { ret5 } : {}),
      ...(num(get('follows')) != null ? { follows: num(get('follows')) } : {}),
      type: info.provider === 'youtube' ? (duration != null && duration > 180 ? 'video' : 'short') : info.photo ? 'photo' : 'video',
      ...(/^https:\/\//.test(cover) ? { cover } : info.provider === 'youtube' ? { cover: `https://i.ytimg.com/vi/${info.id}/oar2.jpg`, coverAlt: `https://i.ytimg.com/vi/${info.id}/hqdefault.jpg` } : {}),
    });
  }
  return { posts, notes, header: true };
}

