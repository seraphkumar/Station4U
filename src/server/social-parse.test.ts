// `npm test`: the platform answers the pull relies on, as saved samples. If TikTok,
// Instagram or YouTube rename a field, these fail before a deploy instead of the
// Posts tab going blank. Node's own test runner, no extra packages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyIgInsights, firstDay, firstHours, logViews, viewSurge, mp4Seconds, instagramPost, isoSecs, marksDue, ytScheduled, vanishedPosts, postNudges, tiktokPost, youtubePost, ytSkipRateFrom, ytStillFrom, ytSkipFromEngaged, fullRead, keepDeep, keepCounts, weeklyPassNow, IG_DEEP, type SocialPost } from './social-parse.ts';

test('TikTok: a video from /v2/video/list/', () => {
  const p = tiktokPost({
    id: '7560000000000000001', create_time: 1762400000, share_url: 'https://www.tiktok.com/@yourname/video/7560000000000000001',
    video_description: "I'm tryna give a fuck. #fyp", duration: 10, view_count: 334, like_count: 26, comment_count: 0, share_count: 0, cover_image_url: 'https://p16-sign.tiktokcdn-us.com/x.jpeg',
  });
  assert.equal(p.id, '7560000000000000001');
  assert.equal(p.createdAt, '2025-11-06T03:33:20.000Z');
  assert.equal(p.views, 334);
  assert.equal(p.likes, 26);
  assert.equal(p.duration, 10);
  assert.equal(p.type, 'video');
  assert.equal(p.cover, 'https://p16-sign.tiktokcdn-us.com/x.jpeg');
  assert.equal(p.saves, null);
});

test('Instagram: a Reel with its insights', () => {
  const p = instagramPost({ id: '18000000000000001', caption: "Don't stop", media_type: 'VIDEO', media_product_type: 'REELS', permalink: 'https://www.instagram.com/reel/abc/', timestamp: '2026-11-01T08:00:00+0000', like_count: 1, comments_count: 0, thumbnail_url: 'https://scontent.cdninstagram.com/t.jpg' });
  assert.equal(p.type, 'reels');
  assert.equal(p.cover, 'https://scontent.cdninstagram.com/t.jpg');
  applyIgInsights(p, { data: [
    { name: 'views', values: [{ value: 10 }] }, { name: 'reach', values: [{ value: 9 }] }, { name: 'saved', values: [{ value: 2 }] }, { name: 'shares', values: [{ value: 1 }] },
    { name: 'ig_reels_avg_watch_time', values: [{ value: 4320 }] }, { name: 'reels_skip_rate', values: [{ value: 0.42 }] },
  ] });
  assert.equal(p.views, 10);
  assert.equal(p.reach, 9);
  assert.equal(p.saves, 2);
  assert.equal(p.shares, 1);
  assert.equal(p.avgWatch, 4.3);
  assert.equal(p.skipRate, 42);
  // a percent in, a percent out
  assert.equal(applyIgInsights({ ...p }, { data: [{ name: 'reels_skip_rate', values: [{ value: 61.26 }] }] }).skipRate, 61.3);
});

test('Instagram: a photo keeps its image as the cover', () => {
  const p = instagramPost({ id: '1', media_type: 'IMAGE', media_product_type: 'FEED', media_url: 'https://scontent.cdninstagram.com/p.jpg', timestamp: '2026-11-03T08:00:00+0000' });
  assert.equal(p.type, 'feed');
  assert.equal(p.cover, 'https://scontent.cdninstagram.com/p.jpg');
});

test('YouTube: a Short and a long video', () => {
  const short = youtubePost({ id: 'abc123', snippet: { title: 'HAVE NO FEAR', description: '#shorts', publishedAt: '2026-11-07T01:00:00Z', thumbnails: { high: { url: 'https://i.ytimg.com/vi/abc123/hqdefault.jpg' } } }, statistics: { viewCount: '120', likeCount: '7', commentCount: '1' }, contentDetails: { duration: 'PT24S' }, status: { privacyStatus: 'public' } });
  assert.equal(short.type, 'short');
  assert.equal(short.url, 'https://www.youtube.com/shorts/abc123');
  assert.equal(short.duration, 24);
  assert.equal(short.views, 120);
  assert.equal(short.cover, 'https://i.ytimg.com/vi/abc123/oardefault.jpg');
  assert.equal(short.coverAlt, 'https://i.ytimg.com/vi/abc123/hqdefault.jpg');
  const long = youtubePost({ id: 'def456', snippet: { title: 'Live set', publishedAt: '2026-11-07T01:00:00Z', thumbnails: { medium: { url: 'https://i.ytimg.com/vi/def456/mqdefault.jpg' } } }, statistics: { viewCount: '5' }, contentDetails: { duration: 'PT1H2M3S' }, status: { privacyStatus: 'unlisted' } });
  assert.equal(long.type, 'video (unlisted)');
  assert.equal(long.duration, 3723);
  assert.equal(long.url, 'https://www.youtube.com/watch?v=def456');
  assert.equal(isoSecs('P1DT2H'), 93600);
  assert.equal(isoSecs('bad'), null);
});

test('YouTube: a scheduled upload is held back until it is public', () => {
  assert.equal(ytScheduled({ id: 'a', status: { privacyStatus: 'private', publishAt: '2026-11-12T18:00:00Z' } }), true);
  assert.equal(ytScheduled({ id: 'b', status: { privacyStatus: 'public' } }), false);
  assert.equal(ytScheduled({ id: 'c', status: { privacyStatus: 'private' } }), false);
});

test('YouTube: the skip rate off a retention curve', () => {
  // a 30s Short: 3s is 10% in; the curve starts at 1.2 (replays), 0.7 still there at 10%
  const rows = [[0, 1.2], [0.05, 0.95], [0.1, 0.7], [0.2, 0.5], [1, 0.1]];
  // still watching 0.7, less 0.2 replays = 0.5, so 50% skipped
  assert.equal(ytSkipRateFrom(rows, 30), 50);
  // between points: 3s of 60s is 5%, exactly a point here; 3s of 40s is 7.5%, halfway 0.95 and 0.7
  assert.equal(ytSkipRateFrom(rows, 40), 37.5);
  assert.equal(ytSkipRateFrom([], 30), null);
  assert.equal(ytSkipRateFrom(rows, 3), null);
});

test('YouTube: still watching at 0:05 off a retention curve', () => {
  const rows = [[0, 1.2], [0.05, 0.95], [0.1, 0.7], [0.2, 0.5], [1, 0.1]];
  // 5s of 50s is 10% in: 0.7 there, less 0.2 replays = 50% still watching
  assert.equal(ytStillFrom(rows, 50), 50);
  // 5s of 25s is 20% in: 0.5 less 0.2 = 30%
  assert.equal(ytStillFrom(rows, 25), 30);
  assert.equal(ytStillFrom(rows, 5), null);
  assert.equal(ytStillFrom([], 30), null);
});

test('YouTube: the skip rate off engaged views', () => {
  // 862 views, 649 engaged: 213 swiped away early, 24.7%
  assert.equal(ytSkipFromEngaged(862, 649), 24.7);
  assert.equal(ytSkipFromEngaged(100, 100), 0);
  assert.equal(ytSkipFromEngaged(100, 120), 0); // never below 0
  assert.equal(ytSkipFromEngaged(0, 0), null);
  assert.equal(ytSkipFromEngaged(100, null), null);
});

test('first hours: the snapshot nearest each mark, within 45 minutes', () => {
  const t0 = '2026-11-07T02:20:00Z';
  const snaps = [['2026-11-07T03:17:00Z', 120], ['2026-11-07T04:17:00Z', 200], ['2026-11-07T08:17:00Z', 410], ['2026-11-08T02:17:00Z', 560]].map(([at, views]) => ({ at: String(at), views: Number(views) }));
  assert.deepEqual(firstHours(t0, snaps), { 1: 120, 6: 410, 24: 560 });
  assert.deepEqual(firstHours('bad', snaps), {});
});

test('hour marks: which posts are due in a minute', () => {
  const posts = [
    { provider: 'tiktok', id: 'a', createdAt: '2026-11-07T18:00:20Z' },
    { provider: 'instagram', id: 'b', createdAt: '2026-11-07T18:00:40+0000' },
    { provider: 'tiktok', id: 'c', createdAt: '2026-11-07T20:30:00Z' },
    { provider: 'tiktok', id: 'old', createdAt: '2026-11-01T18:00:00Z' },
    { provider: 'youtube', id: 'bad', createdAt: '' },
  ];
  const minute = (iso: string) => { const t = Date.parse(iso); return [t - 60_000, t] as const; };
  // 19:01 covers 19:00:01 to 19:01:00: both 1 hour marks
  assert.deepEqual(marksDue(posts, ...minute('2026-11-07T19:01:00Z'), 15), [
    { provider: 'tiktok', marks: [{ id: 'a', h: 1 }], max: 4 },
    { provider: 'instagram', marks: [{ id: 'b', h: 1 }], max: 3 },
  ]);
  // the next day: the 24 hour marks
  assert.deepEqual(marksDue(posts, ...minute('2026-11-08T18:01:00Z'), 15).map((m) => m.marks), [[{ id: 'a', h: 24 }], [{ id: 'b', h: 24 }]]);
  // a minute later: nothing
  assert.deepEqual(marksDue(posts, ...minute('2026-11-08T18:02:00Z'), 15), []);
  // a quiet minute, and the cap
  assert.deepEqual(marksDue(posts, ...minute('2026-11-07T19:05:00Z'), 15), []);
  assert.equal(marksDue(posts, ...minute('2026-11-07T21:30:00Z'), 2)[0]?.max, 2);
});

test('nudges: new post, tier crossed, Skip Win', () => {
  const now = Date.parse('2026-11-08T12:00:00Z');
  const base = { id: '1', url: '', caption: 'Music OTW\nmore', createdAt: '2026-11-07T02:20:00Z', views: 400, likes: 0, comments: 0, shares: 0, saves: null, reach: null, duration: 10, type: 'video' };
  assert.deepEqual(postNudges('TikTok', null, base, now).map((x) => x.kind), ['new']);
  // an old post seen for the first time (the pull was widened) is not news
  assert.deepEqual(postNudges('TikTok', null, { ...base, createdAt: '2026-10-01T00:00:00Z' }, now), []);
  const crossed = postNudges('TikTok', base, { ...base, views: 12_000 }, now);
  assert.deepEqual(crossed.map((x) => x.text), ['Music OTW passed 500 views on TikTok', 'Music OTW passed 10K views on TikTok']);
  const win = postNudges('Instagram', { ...base, skipRate: 55 }, { ...base, skipRate: 31 }, now);
  assert.equal(win[0]?.kind, 'skipwin');
  // already a Skip Win last pull: no repeat
  assert.deepEqual(postNudges('Instagram', { ...base, skipRate: 31 }, { ...base, skipRate: 30 }, now), []);
  // under a day old: wait
  assert.deepEqual(postNudges('Instagram', { ...base, createdAt: '2026-11-08T11:00:00Z' }, { ...base, createdAt: '2026-11-08T11:00:00Z', skipRate: 30 }, now), []);
});

test('first day: every pull in the first 24 hours, minutes after posting', () => {
  const t0 = '2026-11-07T02:20:00Z';
  const snaps = [
    { at: '2026-11-07T04:20:00Z', views: 200, likes: 9, comments: 1, shares: 0 },
    { at: '2026-11-07T03:20:00Z', views: 120, likes: 5, comments: null, shares: 0 },
    { at: '2026-11-08T02:40:00Z', views: 560, likes: 30, comments: 4, shares: 2 },
    { at: '2026-11-08T03:20:00Z', views: 600, likes: 31, comments: 4, shares: 2 },
  ];
  assert.deepEqual(firstDay(t0, snaps), [[60, 120, 5, null, 0], [120, 200, 9, 1, 0], [1460, 560, 30, 4, 2]]);
  assert.deepEqual(firstDay('bad', snaps), []);
});

test('video length: from an MP4 movie header (mvhd), or the segment index of a fragmented file', () => {
  const box = (tag: string, body: number[]) => { const n = 8 + body.length; return [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255, ...[...tag].map((c) => c.charCodeAt(0)), ...body]; };
  const u32 = (v: number) => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
  const mvhd = (scale: number, dur: number) => box('mvhd', [0, 0, 0, 0, ...u32(0), ...u32(0), ...u32(scale), ...u32(dur), ...new Array(80).fill(0)]);
  assert.equal(mp4Seconds(new Uint8Array([...box('ftyp', u32(0)), ...box('moov', mvhd(1000, 7400))])), 7.4);
  // a fragmented file: mvhd says 0, the sidx holds two segments of 3 s and 4.4 s at 90 kHz
  const sidx = box('sidx', [0, 0, 0, 0, ...u32(1), ...u32(90000), ...u32(0), ...u32(0), 0, 0, 0, 2, ...u32(1), ...u32(270000), ...u32(0), ...u32(1), ...u32(396000), ...u32(0)]);
  assert.equal(mp4Seconds(new Uint8Array([...box('moov', mvhd(1000, 0)), ...sidx])), 7.4);
  assert.equal(mp4Seconds(new Uint8Array(box('ftyp', u32(0)))), null);
});

test('deleted posts: gone from the answer inside the stretch it covers', () => {
  const pulled = [{ id: 'new', createdAt: '2026-11-11T17:00:00Z' }, { id: 'old', createdAt: '2026-11-01T17:00:00Z' }];
  const stored = [...pulled, { id: 'dup', createdAt: '2026-11-11T17:01:00Z' }, { id: 'older', createdAt: '2026-10-01T17:00:00Z' }];
  assert.deepEqual(vanishedPosts(stored, pulled), ['dup']);
  assert.deepEqual(vanishedPosts(stored, []), []);
  const many = ['a', 'b', 'c', 'd'].map((id) => ({ id, createdAt: '2026-11-05T00:00:00Z' }));
  assert.deepEqual(vanishedPosts([...stored, ...many], pulled), []);
  // over the cap: only the ones unlisted for 6 hours or more are stamped
  const now = Date.parse('2026-11-23T09:00:00Z');
  const culled = many.map((m, i) => ({ ...m, seen: i < 3 ? '2026-11-18T10:02:00Z' : '2026-11-23T08:02:00Z' }));
  assert.deepEqual(vanishedPosts([...stored, ...culled], pulled, now), ['a', 'b', 'c']);
});

test('Full read: first week every pull, older posts weekly, when unread, stale or jumping', () => {
  const now = Date.parse('2026-11-13T19:02:00Z');
  const day = 86400_000;
  const at = (daysAgo: number) => new Date(now - daysAgo * day).toISOString();
  const read = { likes: 100, comments: 10, deepAt: at(2) };
  // First week: always.
  assert.equal(fullRead({ createdAt: at(3), likes: 1, comments: 0 }, read, now, false), 'week');
  assert.equal(fullRead({ createdAt: at(6.9), likes: 1, comments: 0 }, null, now, false), 'week');
  // Older: only on the weekly pull...
  assert.equal(fullRead({ createdAt: at(20), likes: 101, comments: 10 }, read, now, false), null);
  assert.equal(fullRead({ createdAt: at(20), likes: 101, comments: 10 }, read, now, true), 'weekly');
  // ...or never read, or not for over 8 days.
  assert.equal(fullRead({ createdAt: at(20), likes: 100, comments: 10 }, null, now, false), 'unread');
  assert.equal(fullRead({ createdAt: at(20), likes: 100, comments: 10 }, { likes: 100, comments: 10 }, now, false), 'unread');
  assert.equal(fullRead({ createdAt: at(20), likes: 100, comments: 10 }, { ...read, deepAt: at(8.5) }, now, false), 'stale');
  // A jump: 10 more and 10% more since the last pull.
  assert.equal(fullRead({ createdAt: at(20), likes: 115, comments: 10 }, read, now, false), 'jump');
  assert.equal(fullRead({ createdAt: at(20), likes: 109, comments: 10 }, read, now, false), null); // 9 more
  assert.equal(fullRead({ createdAt: at(20), likes: 1010, comments: 0 }, { likes: 1000, comments: 0, deepAt: at(1) }, now, false), null); // 10 more, but 1%
  assert.equal(fullRead({ createdAt: at(20), likes: 12, comments: 0 }, { likes: 1, comments: 0, deepAt: at(1) }, now, false), 'jump');
});

test('Full read: a skipped post keeps what its last read found', () => {
  const prev = { id: '1', url: '', caption: '', createdAt: '', views: 900, likes: 50, comments: 2, shares: 4, saves: 3, reach: 700, duration: 20, avgWatch: 6.1, skipRate: 33.3, deepAt: '2026-11-09T14:02:00Z', type: 'reels' } as SocialPost;
  const fresh = { id: '1', url: '', caption: '', createdAt: '', views: null, likes: 52, comments: 2, shares: null, saves: null, reach: null, duration: null, type: 'reels' } as SocialPost;
  const kept = keepDeep(fresh, prev, IG_DEEP);
  assert.deepEqual([kept.views, kept.reach, kept.saves, kept.shares, kept.avgWatch, kept.skipRate, kept.deepAt, kept.likes], [900, 700, 3, 4, 6.1, 33.3, '2026-11-09T14:02:00Z', 52]);
});

test('Weekly pull: Sunday 6am Pacific, winter and summer time', () => {
  assert.equal(weeklyPassNow(new Date('2026-11-15T14:02:00Z')), true); // Sun 6:02 PST
  assert.equal(weeklyPassNow(new Date('2026-11-15T13:02:00Z')), false); // Sun 5:02 PST
  assert.equal(weeklyPassNow(new Date('2026-11-14T14:02:00Z')), false); // Sat
  assert.equal(weeklyPassNow(new Date('2026-07-12T13:02:00Z')), true); // Sun 6:02 PDT
});

test('A surge on an older post: the views log and the check', () => {
  const H = 3600_000, D = 24 * H, t0 = Date.parse('2026-11-01T18:00:00Z');
  // one point every 6 hours at most, nothing older than 9 days, no point without views
  let log = logViews(undefined, t0, 10);
  log = logViews(log, t0 + 2 * H, 12);
  assert.equal(log.length, 1);
  log = logViews(log, t0 + 6 * H, 14);
  assert.equal(log.length, 2);
  assert.equal(logViews(log, t0 + 12 * H, null).length, 2);
  assert.deepEqual(logViews(log, t0 + 10 * D, 20), [[t0 + 10 * D, 20]]);
  assert.equal(logViews(log, NaN, 20).length, 2);
  // a quiet older post: 2 views a day, then 300 in its last day
  const quiet: [number, number][] = [[t0 + 8 * D, 500], [t0 + 9 * D, 502], [t0 + 10 * D, 504]];
  assert.equal(viewSurge('2026-11-01T18:00:00Z', quiet, { 48: 480 }, t0 + 10 * D + H), null);
  const hot: [number, number][] = [...quiet, [t0 + 11 * D, 804]];
  assert.deepEqual(viewSurge('2026-11-01T18:00:00Z', hot, { 48: 480 }, t0 + 11 * D + H), { perDay: 300, usual: 2 });
  // too young, too stale, too small a gain
  assert.equal(viewSurge(new Date(t0 + 5 * D).toISOString(), hot, undefined, t0 + 11 * D), null);
  assert.equal(viewSurge('2026-11-01T18:00:00Z', hot, { 48: 480 }, t0 + 13 * D), null);
  const small: [number, number][] = [...quiet, [t0 + 11 * D, 560]];
  assert.equal(viewSurge('2026-11-01T18:00:00Z', small, { 48: 480 }, t0 + 11 * D + H), null);
  // only two points: usual comes from the 48 hour mark (480 at day 2, 504 at day 10: 3 a day)
  assert.deepEqual(viewSurge('2026-11-01T18:00:00Z', [[t0 + 10 * D, 504], [t0 + 11 * D, 804]], { 48: 480 }, t0 + 11 * D), { perDay: 300, usual: 3 });
  // a post that always gets a lot a day isn't surging
  assert.equal(viewSurge('2026-11-01T18:00:00Z', [[t0 + 9 * D, 5000], [t0 + 10 * D, 5300], [t0 + 11 * D, 5600]], undefined, t0 + 11 * D), null);
});

test('Comments: counted as the app sends them', () => {
  const base = { id: '1', create_time: 1762400000, view_count: 100 };
  assert.equal(tiktokPost({ ...base, comment_count: 5 }).comments, 5);
  assert.equal(tiktokPost(base).comments, null);
  assert.equal(instagramPost({ id: '2', comments_count: 3 }).comments, 3);
});

test('A blank answer (every count 0) keeps the best counts known', () => {
  const base = { id: 'a', url: '', caption: '', createdAt: '2026-11-18T18:25:16.000Z', saves: null, reach: null, duration: 20, type: 'video' } as SocialPost;
  const blank = { ...base, views: 0, likes: 0, comments: 0, shares: 0 };
  const prev = { ...base, views: 105, likes: 6, comments: 0, shares: 1 };
  assert.deepEqual([keepCounts(blank, prev).views, keepCounts(blank, prev).likes, keepCounts(blank, prev).shares], [105, 6, 1]);
  // already blanked: the best first-hours row, else the top of the views log
  const zeroed = { ...blank, vlog: [[1, 13], [2, 0]] as [number, number][] };
  assert.equal(keepCounts(blank, zeroed, { at: 'x', views: 105, likes: 6, comments: 0, shares: 0 }).views, 105);
  assert.equal(keepCounts(blank, zeroed).views, 13);
  // a real read, a new post, a post that never had views: as pulled
  assert.equal(keepCounts({ ...blank, views: 120 }, prev).views, 120);
  assert.equal(keepCounts(blank, null).views, 0);
  assert.equal(keepCounts(blank, { ...blank }).views, 0);
});
