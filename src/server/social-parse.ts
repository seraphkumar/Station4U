// What each platform's answer turns into: one SocialPost per item. Pure
// functions with no fetch and no D1, so they can be tested with a saved answer
// (social-parse.test.ts, `npm test`): a field renamed on TikTok's, Instagram's
// or YouTube's side then fails a test instead of showing up as an empty row.

export type SocialPost = {
  id: string;
  url: string;
  caption: string;
  createdAt: string; // ISO
  removed?: string; // ISO, when a pull first found it deleted on the app; the Station keeps it
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  reach: number | null;
  duration: number | null;
  avgWatch?: number | null; // seconds per play, Instagram Reels and YouTube
  skipRate?: number | null; // percent gone by 0:03: Instagram Reels (reels_skip_rate), YouTube (from the retention curve)
  follows?: number | null; // new followers from this post, YouTube only (subscribersGained)
  unfollows?: number | null; // subscribers lost on this post, YouTube only (subscribersLost)
  avgPct?: number | null; // average share of the video watched per view, percent, YouTube only (averageViewPercentage; past 100 is rewatching)
  engaged?: number | null; // YouTube Shorts: engaged views, the views YouTube counts as not swiped away early (engagedViews)
  ret5?: number | null;
  skipFrom?: 'engaged' | 'curve'; // YouTube: where skipRate came from (ytSkipFromEngaged, else ytSkipRateFrom)
  deepAt?: string; // Instagram and YouTube: when the post's per-post numbers were last read (fullRead)
  first?: FirstHours; // views after 1, 6, 24 and 48 hours, folded in once the post is two days old (see pullOne)
  track?: Track; // every pull in the post's first 24 hours, folded in with `first` (see firstDay)
  vlog?: ViewLog; // views every 6 hours or so for the last 9 days, for a surge on an older post (logViews, viewSurge)
  type: string;
  from?: 'sheet'; // read from the owner's Google Sheet (sheet.ts), not pulled through the app's API
  cover?: string; // the platform's cover image link; used during the pull, not stored (it expires)
  coverAlt?: string; // a second cover to try when the first won't load (YouTube: the plain 16:9 one)
  video?: string; // Instagram: the video file's link, read once for its length (mp4Seconds); not stored
};

// A number out of whatever the API sent: a number, or digits in a string.
export const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(+v) ? +v : null);

// A YouTube upload this long or shorter counts as a Short (the API has no Shorts flag;
// Shorts can run up to 3 minutes).
export const SHORT_MAX = 180;

// Comments as the app counts them. (A place to take the owner's own comments off the
// count, if they always comment first; the kit counts every comment.)
export const others = (c: number | null): number | null => c;

/* ---------- TikTok: one item of /v2/video/list/ ---------- */
export function tiktokPost(v: Record<string, unknown>): SocialPost {
  return {
    id: String(v.id),
    url: String(v.share_url ?? ''),
    caption: String(v.video_description ?? v.title ?? ''),
    createdAt: new Date(Number(v.create_time) * 1000).toISOString(),
    views: n(v.view_count),
    likes: n(v.like_count),
    comments: others(n(v.comment_count)),
    shares: n(v.share_count),
    saves: null,
    reach: null,
    duration: n(v.duration),
    type: 'video',
    cover: v.cover_image_url ? String(v.cover_image_url) : undefined,
  };
}

/* ---------- a video file's length ---------- */
// The length in seconds from an MP4's header, given some of its bytes (the start of the file,
// or its end when the header sits there): the movie header (mvhd) has a timescale and a
// duration; a fragmented file keeps it in mehd, or in its segment index (sidx). Null when none is in
// the bytes given.
export function mp4Seconds(b: Uint8Array): number | null {
  const at = (tag: string) => {
    const t = [...tag].map((c) => c.charCodeAt(0));
    for (let i = 4; i + 4 <= b.length; i++) if (b[i] === t[0] && b[i + 1] === t[1] && b[i + 2] === t[2] && b[i + 3] === t[3]) return i + 4;
    return -1;
  };
  const u32 = (i: number) => (i + 4 <= b.length ? ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3] : NaN);
  const u64 = (i: number) => u32(i) * 2 ** 32 + u32(i + 4);
  const mv = at('mvhd');
  if (mv < 0 && at('sidx') < 0) return null;
  const v1 = mv >= 0 && b[mv] === 1;
  const scale = mv < 0 ? NaN : u32(mv + (v1 ? 20 : 12));
  let dur = mv < 0 ? 0 : v1 ? u64(mv + 24) : u32(mv + 16);
  let sc = scale;
  if (!dur) { const me = at('mehd'); if (me >= 0) dur = b[me] === 1 ? u64(me + 4) : u32(me + 4); }
  // A fragmented file with neither: its segment index (sidx) adds up every segment's length.
  if (!dur) {
    const sx = at('sidx');
    if (sx >= 0) {
      const v = b[sx], o = sx + 12 + (v === 1 ? 16 : 8);
      sc = u32(sx + 8); dur = 0;
      const n = (b[o + 2] << 8) + b[o + 3];
      for (let k = 0; k < n; k++) dur += u32(o + 4 + k * 12 + 4);
    }
  }
  if (!(sc > 0) || !(dur > 0) || !Number.isFinite(dur)) return null;
  const s = dur / sc;
  return s > 0 && s < 4 * 3600 ? Math.round(s * 10) / 10 : null;
}

/* ---------- Instagram: one item of /{account}/media, then its insights ---------- */
export function instagramPost(m: Record<string, unknown>): SocialPost {
  return {
    id: String(m.id),
    url: String(m.permalink ?? ''),
    caption: String(m.caption ?? ''),
    createdAt: String(m.timestamp ?? ''),
    views: null,
    likes: n(m.like_count),
    comments: others(n(m.comments_count)),
    shares: null,
    saves: null,
    reach: null,
    duration: null,
    type: String(m.media_product_type ?? m.media_type ?? '').toLowerCase(),
    // Videos give a thumbnail; photos only their image. Instagram's API has no length field, so the pull
    // reads it from the video file itself.
    video: m.media_type === 'VIDEO' && m.media_url ? String(m.media_url) : undefined,
    cover: m.thumbnail_url ? String(m.thumbnail_url) : m.media_type === 'IMAGE' || m.media_type === 'CAROUSEL_ALBUM' ? (m.media_url ? String(m.media_url) : undefined) : undefined,
  };
}
export type IgInsights = { data?: { name: string; values?: { value: number }[] }[]; error?: { message?: string } };
// Lays the insights answer over the post: views, reach, saves, shares, and for Reels
// the average watch time (milliseconds in, seconds out) and the skip rate (a fraction
// or a percent in, a percent out).
export function applyIgInsights(post: SocialPost, ins: IgInsights): SocialPost {
  for (const d of ins.data ?? []) {
    const v = n(d.values?.[0]?.value);
    if (d.name === 'views') post.views = v;
    else if (d.name === 'reach') post.reach = v;
    else if (d.name === 'saved') post.saves = v;
    else if (d.name === 'shares') post.shares = v;
    else if (d.name === 'ig_reels_avg_watch_time' && v != null) post.avgWatch = Math.round(v / 100) / 10;
    else if (d.name === 'reels_skip_rate' && v != null) post.skipRate = Math.round((v <= 1 ? v * 100 : v) * 10) / 10;
  }
  return post;
}

/* ---------- which posts get the per-post read ---------- */
// Instagram's views, shares, saves, skip rate and avg watch cost one call per post
// (likes and comments come free in the list), and so does a YouTube video's retention
// curve. Posts in their first week get that read every pull; older ones get it in the
// weekly pull (Sunday 6am Pacific, `weeklyPassNow`, before the 7am brief), when they
// were never read or not for over 8 days (a missed Sunday catches up), or when their
// likes and comments jump (an old post taking off): at least 10 more than the last pull
// and at least 10% more. Everything else keeps the numbers the last read found.
export const WEEK_MS = 7 * 86400_000;
export const STALE_MS = 8 * 86400_000;
export const JUMP_MIN = 10;
export const JUMP_SHARE = 0.1;
type Prior = { likes?: number | null; comments?: number | null; deepAt?: string } | null | undefined;
export type ReadWhy = 'week' | 'weekly' | 'unread' | 'stale' | 'jump';
export function fullRead(post: Pick<SocialPost, 'createdAt' | 'likes' | 'comments'>, prev: Prior, nowMs: number, weekly: boolean): ReadWhy | null {
  const age = nowMs - Date.parse(post.createdAt);
  if (!Number.isFinite(age) || age <= WEEK_MS) return 'week';
  if (weekly) return 'weekly';
  if (!prev || !prev.deepAt) return 'unread';
  if (nowMs - Date.parse(prev.deepAt) > STALE_MS) return 'stale';
  const was = (prev.likes ?? 0) + (prev.comments ?? 0), now = (post.likes ?? 0) + (post.comments ?? 0);
  if (now - was >= JUMP_MIN && now - was >= was * JUMP_SHARE) return 'jump';
  return null;
}
// What a post skipped this pull keeps from its last read.
export const IG_DEEP = ['views', 'reach', 'saves', 'shares', 'avgWatch', 'skipRate', 'deepAt'] as const;
export function keepDeep(post: SocialPost, prev: SocialPost, keys: readonly (keyof SocialPost)[]): SocialPost {
  for (const k of keys) if (prev[k] !== undefined) (post as Record<string, unknown>)[k] = prev[k];
  return post;
}
// The weekly pull: the hourly pull that starts in the 6am hour Pacific on a Sunday.
export function weeklyPassNow(d = new Date()): boolean {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value;
  return get('weekday') === 'Sun' && Number(get('hour')) === 6;
}

/* ---------- YouTube: one item of /videos ---------- */
// "PT1M30S" to seconds.
export const isoSecs = (d: unknown): number | null => {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(d ?? ''));
  return m ? (+(m[1] ?? 0)) * 86400 + (+(m[2] ?? 0)) * 3600 + (+(m[3] ?? 0)) * 60 + (+(m[4] ?? 0)) : null;
};
export type YtVideo = {
  id: string;
  snippet?: { title?: string; description?: string; publishedAt?: string; thumbnails?: Record<string, { url?: string }> };
  statistics?: Record<string, string>;
  contentDetails?: { duration?: string };
  status?: { privacyStatus?: string; publishAt?: string };
};
// Scheduled, not out yet: YouTube keeps a scheduled upload private with the time it goes public in
// status.publishAt (cleared once it is public). The Station shows a post only once it is posted, so the
// pull leaves these out.
export const ytScheduled = (v: YtVideo): boolean => !!v.status?.publishAt && v.status?.privacyStatus !== 'public';
export function youtubePost(v: YtVideo): SocialPost {
  const secs = isoSecs(v.contentDetails?.duration);
  const text = `${v.snippet?.title ?? ''}\n${v.snippet?.description ?? ''}`;
  const short = (secs != null && secs > 0 && secs <= SHORT_MAX) || /#shorts?\b/i.test(text);
  const th = v.snippet?.thumbnails ?? {};
  return {
    id: v.id,
    url: short ? `https://www.youtube.com/shorts/${v.id}` : `https://www.youtube.com/watch?v=${v.id}`,
    // The title is the hook; the description follows on the next lines.
    caption: [v.snippet?.title, v.snippet?.description].filter(Boolean).join('\n'),
    createdAt: v.snippet?.publishedAt ?? '',
    views: n(v.statistics?.viewCount),
    likes: n(v.statistics?.likeCount),
    comments: others(n(v.statistics?.commentCount)),
    shares: null,
    saves: null,
    reach: null,
    duration: secs,
    type: short ? 'short' : v.status?.privacyStatus && v.status.privacyStatus !== 'public' ? `video (${v.status.privacyStatus})` : 'video',
    // A Short's cover in its own 9:16 shape; the plain one (16:9, with bars) as the fallback.
    cover: short ? `https://i.ytimg.com/vi/${v.id}/oardefault.jpg` : th.high?.url ?? th.medium?.url,
    coverAlt: th.high?.url ?? th.medium?.url ?? th.default?.url,
  };
}

// The share of views gone by 0:03, off a video's audience retention curve (Analytics:
// audienceWatchRatio by elapsedVideoTimeRatio): the ratio still watching at 3 seconds,
// straight-line between the two nearest points, taken from 100%. A Short loops, and
// every loop passes 0:03 again, so the curve counts replays: whatever the start shows
// above 100% is replays and comes off first. An estimate; null without a curve.
export function ytSkipRateFrom(rows: (string | number)[][] | undefined, secs: number | null): number | null {
  const still = curveStill(rows, secs, 3);
  return still == null ? null : Math.round(Math.max(0, Math.min(100, (1 - still) * 100)) * 10) / 10;
}
// The share still watching at 0:05, off the same curve with replays taken out the same way. Null for a
// video 5 seconds or shorter.
export function ytStillFrom(rows: (string | number)[][] | undefined, secs: number | null, at = 5): number | null {
  const still = curveStill(rows, secs, at);
  return still == null ? null : Math.round(Math.max(0, Math.min(100, still * 100)) * 10) / 10;
}
// The ratio still watching `at` seconds in, less the replays the curve's start shows, at most 1.
function curveStill(rows: (string | number)[][] | undefined, secs: number | null, at: number): number | null {
  if (!secs || secs <= at) return null;
  const pts = (rows ?? []).map(([x, y]) => [Number(x), Number(y)] as const).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (!pts.length) return null;
  const t = at / secs;
  const after = pts.findIndex(([x]) => x >= t);
  let w: number;
  if (after <= 0) w = pts[Math.max(0, after)][1];
  else {
    const [x0, y0] = pts[after - 1], [x1, y1] = pts[after];
    w = x1 === x0 ? y1 : y0 + ((y1 - y0) * (t - x0)) / (x1 - x0);
  }
  const replays = Math.max(0, pts[0][1] - 1);
  return Math.min(1, w - replays);
}

// YouTube's own skip rate for a Short: the views it did not count as engaged (swiped away
// in the first moments), out of all views in the same Analytics report. YouTube doesn't
// say how many seconds "engaged" takes, so it is close to, not exactly, gone by 0:03.
// Null without both numbers or with no views yet.
export function ytSkipFromEngaged(views: number | null | undefined, engaged: number | null | undefined): number | null {
  if (views == null || engaged == null || !(views > 0)) return null;
  return Math.round(Math.max(0, Math.min(100, (1 - engaged / views) * 100)) * 10) / 10;
}

/* ---------- a post's first hours ---------- */
// The views at each hour mark after a post went up, read off the hourly snapshots
// (station_hours): the snapshot nearest the mark, within 45 minutes, else nothing.
export const HOUR_MARKS = [1, 6, 24, 48] as const;
export type FirstHours = Partial<Record<(typeof HOUR_MARKS)[number], number>>;
export function firstHours(createdAt: string, snaps: { at: string; views: number | null }[]): FirstHours {
  const t0 = Date.parse(createdAt);
  const out: FirstHours = {};
  if (!Number.isFinite(t0) || !snaps.length) return out;
  for (const h of HOUR_MARKS) {
    const want = t0 + h * 3600_000;
    let best: { d: number; v: number } | null = null;
    for (const s of snaps) {
      if (s.views == null) continue;
      const d = Math.abs(Date.parse(s.at) - want);
      if (d <= 45 * 60_000 && (!best || d < best.d)) best = { d, v: s.views };
    }
    if (best) out[h] = best.v;
  }
  return out;
}

/* ---------- a post's first day ---------- */
// Every pull in the 24 hours after a post went up, for the small line in the Posts hover
// cards: [minutes after posting, views, likes, comments, shares], oldest first. A pull up
// to 30 minutes past the 24 hour mark still counts, so the 24 hour mark pull lands in it.
export type Snap = { at: string; views: number | null; likes?: number | null; comments?: number | null; shares?: number | null };
export type Track = [number, number | null, number | null, number | null, number | null][];
export const TRACK_MINUTES = 24 * 60 + 30;
export function firstDay(createdAt: string, snaps: Snap[]): Track {
  const t0 = Date.parse(createdAt);
  if (!Number.isFinite(t0)) return [];
  const out: Track = [];
  for (const s of snaps) {
    const m = Math.round((Date.parse(s.at) - t0) / 60_000);
    if (!Number.isFinite(m) || m < 0 || m > TRACK_MINUTES) continue;
    out.push([m, s.views ?? null, s.likes ?? null, s.comments ?? null, s.shares ?? null]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/* ---------- a surge on an older post ---------- */
// Older videos sometimes take off again days later. Each post keeps a short log of its
// views, [read at ms, views], one point every 6 hours or so for the last 9 days. `at` is
// when the views were read: the pull's time on TikTok and YouTube (views every pull),
// `deepAt` on Instagram (views come only with the per-post read, so a stale copy adds no point).
export type ViewLog = [number, number][];
export const VLOG_GAP_MS = 6 * 3600_000 - 10 * 60_000;
export const VLOG_KEEP_MS = 9 * 86400_000;
export function logViews(prev: ViewLog | undefined, atMs: number, views: number | null): ViewLog {
  if (!Number.isFinite(atMs)) return prev ?? [];
  const log = (prev ?? []).filter(([t]) => atMs - t <= VLOG_KEEP_MS);
  if (views == null) return log;
  const last = log[log.length - 1];
  if (last && (atMs - last[0] < VLOG_GAP_MS || atMs <= last[0])) return log;
  return [...log, [atMs, views]];
}
// A surge: a post at least a week old that gained at least 100 views a day since its newest point a day or
// more back, and at least 3 times what it usually gets a day. Usual is the daily gain over the day or more
// before that point, else since its 48 hour mark, else since it went up. The newest read must be under 36
// hours old, so the tag goes away once the views settle or stop being read.
export const SURGE = { ageDays: 7, minPerDay: 100, times: 3, freshHours: 36 } as const;
export type Surge = { perDay: number; usual: number };
export function viewSurge(createdAt: string, log: ViewLog | undefined, first: FirstHours | undefined, nowMs: number): Surge | null {
  const t0 = Date.parse(createdAt), day = 86400_000;
  if (!Number.isFinite(t0) || !log || log.length < 2 || nowMs - t0 < SURGE.ageDays * day) return null;
  const [curAt, cur] = log[log.length - 1];
  if (nowMs - curAt > SURGE.freshHours * 3600_000) return null;
  const before = (ms: number) => { for (let i = log.length - 1; i >= 0; i--) if (log[i][0] <= ms) return log[i]; return null; };
  const ref = before(curAt - day);
  if (!ref) return null;
  const perDay = (cur - ref[1]) / ((curAt - ref[0]) / day);
  const base = before(ref[0] - day);
  const from: [number, number] | null = base ?? (first?.[48] != null && ref[0] - t0 > 3 * day ? [t0 + 2 * day, first[48]] : ref[0] - t0 > day ? [t0, 0] : null);
  if (!from) return null;
  const usual = Math.max(0, (ref[1] - from[1]) / ((ref[0] - from[0]) / day));
  if (perDay < SURGE.minPerDay || perDay < SURGE.times * Math.max(usual, 1)) return null;
  return { perDay: Math.round(perDay), usual: Math.round(usual) };
}

// Which posts reach an hour mark in (fromMs, toMs]: the every-minute check (worker.ts
// scheduled) pulls just those platforms then, so each post is read at its own marks,
// whatever time it went up. Per platform: the marks due, and how many of the newest
// posts the pull must read to reach the oldest of them (plus two, at most `cap`).
export type MarkPost = { provider: string; id: string; createdAt: string };
export type MarkPull = { provider: string; marks: { id: string; h: number }[]; max: number };
export function marksDue(posts: MarkPost[], fromMs: number, toMs: number, cap: number): MarkPull[] {
  const out = new Map<string, MarkPull & { oldest: number }>();
  for (const p of posts) {
    const t0 = Date.parse(p.createdAt);
    if (!Number.isFinite(t0)) continue;
    for (const h of HOUR_MARKS) {
      const at = t0 + h * 3600_000;
      if (at <= fromMs || at > toMs) continue;
      const m = out.get(p.provider) ?? out.set(p.provider, { provider: p.provider, marks: [], max: 0, oldest: t0 }).get(p.provider)!;
      m.marks.push({ id: p.id, h });
      m.oldest = Math.min(m.oldest, t0);
    }
  }
  return [...out.values()].map(({ oldest, ...m }) => {
    const newer = posts.filter((p) => p.provider === m.provider && Date.parse(p.createdAt) >= oldest).length;
    return { ...m, max: Math.min(cap, newer + 2) };
  });
}

/* ---------- what a pull noticed ---------- */
export const TIERS = [[500, '500 views'], [10_000, '10K views'], [100_000, '100K views']] as const;
export type Nudge = { kind: 'new' | 'tier' | 'skipwin' | 'signups'; text: string; plat?: string; postId?: string };
// A post's new numbers against its last stored ones (none when the post is new).
export function postNudges(plat: string, prev: SocialPost | null, next: SocialPost, nowMs: number): Nudge[] {
  const out: Nudge[] = [];
  const hook = (next.caption || '').split('\n')[0].trim().slice(0, 60) || 'A post';
  const ageMs = nowMs - Date.parse(next.createdAt);
  if (!prev) {
    if (Number.isFinite(ageMs) && ageMs < 7 * 86400_000) out.push({ kind: 'new', text: `New on ${plat}: ${hook}`, plat, postId: next.id });
    return out;
  }
  if (next.views != null) {
    for (const [at, label] of TIERS) if ((prev.views ?? 0) < at && next.views >= at) out.push({ kind: 'tier', text: `${hook} passed ${label} on ${plat}`, plat, postId: next.id });
  }
  // A Skip Win: skip rate under 40 once the post is a day old (the page's rule, SKIP_WIN in app.js).
  if (next.skipRate != null && next.skipRate < 40 && ageMs >= 24 * 3600_000 && !(prev.skipRate != null && prev.skipRate < 40 && nowMs - Date.parse(prev.createdAt) >= 24 * 3600_000 + 3600_000)) {
    out.push({ kind: 'skipwin', text: `${hook} is a Skip Win on ${plat} (${next.skipRate}% skip rate)`, plat, postId: next.id });
  }
  return out;
}

// Posts deleted on the app: stored ones the pull's answer no longer lists although they fall inside the
// stretch it covers (from its oldest post to now). The pull keeps them and stamps them `removed`. An empty
// answer marks nothing. More than `cap` missing at once can be an API hiccup, so then only the ones no
// pull has listed for `waitMs` (their `seen`, the row's fetched_at) are stamped: a hiccup never lasts six
// hourly pulls, a batch of deletes does.
export function vanishedPosts(stored: { id: string; createdAt: string; seen?: string }[], pulled: { id: string; createdAt: string }[], nowMs = Date.now(), cap = 3, waitMs = 6 * 3600_000): string[] {
  if (!pulled.length) return [];
  const oldest = Math.min(...pulled.map((p) => Date.parse(p.createdAt)).filter(Number.isFinite));
  if (!Number.isFinite(oldest)) return [];
  const seen = new Set(pulled.map((p) => p.id));
  const gone = stored.filter((s) => !seen.has(s.id) && Date.parse(s.createdAt) > oldest);
  if (gone.length <= cap) return gone.map((s) => s.id);
  return gone.filter((s) => s.seen && nowMs - Date.parse(s.seen) >= waitMs).map((s) => s.id);
}

/* ---------- a blank answer ---------- */
// TikTok sometimes answers a pull with every count at 0 on every video. Views never really fall to 0 once
// a post has some, so a post whose views come back 0 keeps the best counts known for it instead of saving
// the blank: its stored counts, else (a blank read already stored) its best first-hours row (`snap`,
// station_hours), else the top of its views log.
export function keepCounts(p: SocialPost, prev: SocialPost | null | undefined, snap?: Snap | null): SocialPost {
  if (!prev || p.views !== 0) return p;
  if ((prev.views ?? 0) > 0) return { ...p, views: prev.views, likes: prev.likes, comments: prev.comments, shares: prev.shares };
  if (snap && (snap.views ?? 0) > 0) return { ...p, views: snap.views ?? null, likes: snap.likes ?? p.likes, comments: snap.comments ?? p.comments, shares: snap.shares ?? p.shares };
  const logged = Math.max(0, ...(prev.vlog ?? []).map(([, v]) => v));
  return logged > 0 ? { ...p, views: logged } : p;
}
