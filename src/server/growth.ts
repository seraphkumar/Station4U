// Growth: how the last 30 days compare with the 30 before, the best posts lately, and what changed per
// series. Pure, one source for both the page's Growth tab (app.js vGrowth) and the MCP tool `growth`
// (mcp.ts), tested in growth.test.ts. No AI and no guessing: a number either side lacks stays blank.
//
// It works on videos: the copies of one video on TikTok, Instagram and YouTube count once. The caller
// pairs them (pairPosts on the page, twinsOf in mcp.ts) and hands each video in with its copies.

export type GCopy = { plat: string; views: number | null; skip: number | null; shares: number | null; likes?: number | null };
export type GCard = { id: string; title: string; hook: string; script: string };
export type GVideo = { key: string; date: string; hook: string; series: string; copies: GCopy[]; card?: GCard | null };
export type GTile = { key: 'posts' | 'views' | 'skip' | 'shares'; label: string; now: number | null; before: number | null; lowerIsBetter: boolean; change: 'up' | 'down' | 'same' | null; better: boolean | null };
export type GTop = { key: string; date: string; hook: string; series: string; plats: string[]; views: number | null; skip: number | null; shareRate: number | null; card: GCard | null };
export type GChange = { series: string; now: { median: number; posts: number }; before: { median: number; posts: number }; change: 'up' | 'down' | 'same'; text: string };
export type Growth = {
  today: string;
  period: { from: string; to: string };
  before: { from: string; to: string };
  enough: boolean; // 3 or more videos with a date: below that the tab says what to do instead
  videos: number;
  tiles: GTile[];
  points: { key: string; date: string; views: number; hook: string }[]; // every video with views, oldest first
  median: { date: string; views: number }[]; // the running median of views: each video with the 6 before it
  top: { views: GTop[]; shares: GTop[] };
  changes: GChange[];
  note: string;
};

export const DAYS = 30;
export const TOP_N = 5;
export const SERIES_MIN = 3; // a series needs this many videos on both sides to be compared
export const RUN = 7; // videos in the running median
export const NOTE = 'Small samples are hints, not proof.';

const dayMs = (d: string) => Date.parse(`${d}T12:00:00Z`);
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => dayOf(dayMs(d) + n * 86400_000);

export function median(xs: number[]): number | null {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
// Short counts, the page's way: 950, 1.2K, 34K, 1.5M.
export function short(n: number | null): string {
  if (n == null) return '';
  const a = Math.abs(n);
  if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
  if (a >= 1e4) return Math.round(n / 1e3) + 'K';
  if (a >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
  return String(Math.round(n));
}

// A video's numbers: views added up over its copies; the skip rate the mean of its copies' (YouTube's
// left out: it is worked out, not measured, so it is never compared); shares per 100 views over the
// copies that have both.
export function videoNumbers(v: GVideo): { views: number | null; skip: number | null; shareRate: number | null } {
  const vs = v.copies.map((c) => c.views).filter((x): x is number => x != null);
  const sk = v.copies.filter((c) => c.plat !== 'yt' && c.skip != null).map((c) => c.skip as number);
  const both = v.copies.filter((c) => c.shares != null && c.views != null && c.views > 0);
  const views = both.reduce((a, c) => a + (c.views as number), 0);
  return {
    views: vs.length ? vs.reduce((a, b) => a + b, 0) : null,
    skip: sk.length ? Math.round((sk.reduce((a, b) => a + b, 0) / sk.length) * 10) / 10 : null,
    shareRate: both.length && views > 0 ? Math.round((both.reduce((a, c) => a + (c.shares as number), 0) / views) * 1000) / 10 : null,
  };
}

const way = (now: number, before: number): 'up' | 'down' | 'same' => (now > before ? 'up' : now < before ? 'down' : 'same');

export function growth(videos: GVideo[], today: string): Growth {
  const from = addDays(today, -(DAYS - 1)), beforeTo = addDays(from, -1), beforeFrom = addDays(beforeTo, -(DAYS - 1));
  const dated = videos.filter((v) => /^\d{4}-\d{2}-\d{2}$/.test(v.date)).map((v) => ({ ...v, n: videoNumbers(v) }));
  const nowSet = dated.filter((v) => v.date >= from && v.date <= today);
  const beforeSet = dated.filter((v) => v.date >= beforeFrom && v.date <= beforeTo);
  const med = (set: typeof dated, k: 'views' | 'skip' | 'shareRate') => median(set.map((v) => v.n[k]).filter((x): x is number => x != null));
  const tile = (key: GTile['key'], label: string, now: number | null, before: number | null, lowerIsBetter = false): GTile => {
    const change = now != null && before != null ? way(Math.round(now * 10), Math.round(before * 10)) : null;
    return { key, label, now, before, lowerIsBetter, change, better: change == null || change === 'same' ? null : (change === 'down') === lowerIsBetter };
  };
  // Posts made is a count, so 0 is a real number; the medians need a post with that number on each side.
  const tiles = [
    tile('posts', 'Posts made', nowSet.length, beforeSet.length),
    tile('views', 'Median views', med(nowSet, 'views'), med(beforeSet, 'views')),
    tile('skip', 'Median skip rate', med(nowSet, 'skip'), med(beforeSet, 'skip'), true),
    tile('shares', 'Median shares per 100 views', med(nowSet, 'shareRate'), med(beforeSet, 'shareRate')),
  ];
  if (tiles[0].now === 0 && tiles[0].before === 0) { tiles[0].change = null; tiles[0].better = null; }

  const points = dated.filter((v) => v.n.views != null).sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key))
    .map((v) => ({ key: v.key, date: v.date, views: v.n.views as number, hook: v.hook }));
  const runMed = points.map((p, i) => ({ date: p.date, views: median(points.slice(Math.max(0, i - RUN + 1), i + 1).map((q) => q.views)) as number }));

  const asTop = (v: (typeof dated)[number]): GTop => ({ key: v.key, date: v.date, hook: v.hook, series: v.series, plats: v.copies.map((c) => c.plat), views: v.n.views, skip: v.n.skip, shareRate: v.n.shareRate, card: v.card ?? null });
  const topBy = (k: 'views' | 'shareRate') => nowSet.filter((v) => v.n[k] != null).sort((a, b) => (b.n[k] as number) - (a.n[k] as number) || b.date.localeCompare(a.date)).slice(0, TOP_N).map(asTop);

  const changes: GChange[] = [];
  const names = [...new Set(dated.map((v) => v.series).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  for (const s of names) {
    const a = nowSet.filter((v) => v.series === s && v.n.views != null), b = beforeSet.filter((v) => v.series === s && v.n.views != null);
    if (a.length < SERIES_MIN || b.length < SERIES_MIN) continue;
    const ma = median(a.map((v) => v.n.views as number)) as number, mb = median(b.map((v) => v.n.views as number)) as number;
    const c = way(Math.round(ma), Math.round(mb));
    const text = c === 'same'
      ? `${s}: median views held at ${short(ma)}, ${a.length} posts.`
      : `${s}: median views ${c} from ${short(mb)} to ${short(ma)}, ${a.length} posts.`;
    changes.push({ series: s, now: { median: ma, posts: a.length }, before: { median: mb, posts: b.length }, change: c, text });
  }
  changes.sort((x, y) => Math.abs(y.now.median - y.before.median) - Math.abs(x.now.median - x.before.median));

  return {
    today, period: { from, to: today }, before: { from: beforeFrom, to: beforeTo },
    enough: dated.length >= 3, videos: dated.length,
    tiles, points, median: runMed, top: { views: topBy('views'), shares: topBy('shareRate') }, changes, note: NOTE,
  };
}
