import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, growth, median, short, videoNumbers, NOTE, type GVideo } from './growth.ts';

const today = '2026-12-10';
const vid = (key: string, date: string, views: number | null, o: Partial<GVideo> & { skip?: number | null; shares?: number | null } = {}): GVideo => ({
  key, date, hook: `Hook ${key}`, series: o.series ?? '',
  copies: o.copies ?? [{ plat: 'tt', views, skip: o.skip ?? null, shares: o.shares ?? null }], card: o.card ?? null,
});

test('growth: helpers', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([]), null);
  assert.equal(short(950), '950');
  assert.equal(short(1200), '1.2K');
  assert.equal(short(34_400), '34K');
  assert.equal(short(1_500_000), '1.5M');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('growth: a video adds its copies up, leaves YouTube out of the skip rate, pools shares', () => {
  const n = videoNumbers(vid('a', today, null, { copies: [
    { plat: 'tt', views: 1000, skip: 30, shares: 10 },
    { plat: 'ig', views: 500, skip: 40, shares: null },
    { plat: 'yt', views: 500, skip: 90, shares: 5 },
  ] }));
  assert.deepEqual(n, { views: 2000, skip: 35, shareRate: 1 });
  assert.deepEqual(videoNumbers(vid('b', today, null, { copies: [{ plat: 'yt', views: null, skip: 50, shares: null }] })), { views: null, skip: null, shareRate: null });
});

test('growth: tiles compare this 30 days with the 30 before, blank when a side has nothing', () => {
  const g = growth([
    vid('n1', '2026-12-09', 3000, { skip: 30, shares: 60 }),
    vid('n2', '2026-11-20', 1000, { skip: 40 }),
    vid('n3', '2026-11-11', 2000, { skip: 35 }),
    vid('b1', '2026-11-10', 500, { skip: 50 }),
    vid('b2', '2026-10-12', 700, { skip: 20 }),
    vid('old', '2026-10-11', 9_000_000),
  ], today);
  assert.deepEqual(g.period, { from: '2026-11-11', to: today });
  assert.deepEqual(g.before, { from: '2026-10-12', to: '2026-11-10' });
  assert.equal(g.enough, true);
  const t = Object.fromEntries(g.tiles.map((x) => [x.key, x]));
  assert.deepEqual([t.posts.now, t.posts.before, t.posts.change, t.posts.better], [3, 2, 'up', true]);
  assert.deepEqual([t.views.now, t.views.before, t.views.change, t.views.better], [2000, 600, 'up', true]);
  // Lower is better for the skip rate: it went up, so it got worse.
  assert.deepEqual([t.skip.now, t.skip.before, t.skip.change, t.skip.better], [35, 35, 'same', null]);
  // Only this period has shares: no before, no arrow, nothing invented.
  assert.deepEqual([t.shares.now, t.shares.before, t.shares.change, t.shares.better], [2, null, null, null]);
  assert.deepEqual(g.top.views.map((x) => x.key), ['n1', 'n3', 'n2']);
  assert.deepEqual(g.top.shares.map((x) => x.key), ['n1']);
  assert.equal(g.points.length, 6);
  assert.equal(g.points[0].key, 'old');
  assert.equal(g.median.at(-1)!.views, 1500);
  assert.equal(g.note, NOTE);
});

test('growth: under 3 videos is not enough; a lower skip rate is better', () => {
  assert.equal(growth([vid('a', today, 10)], today).enough, false);
  const g = growth([vid('a', today, 10, { skip: 20 }), vid('b', '2026-11-01', 10, { skip: 30 }), vid('c', '2026-11-02', 10)], today);
  const s = g.tiles.find((x) => x.key === 'skip')!;
  assert.deepEqual([s.change, s.better], ['down', true]);
});

test('growth: a series is compared only with 3 posts on both sides', () => {
  const card = { id: 'k1', title: 'T', hook: 'H', script: 'S' };
  const vs = [
    ...[1, 2, 3].map((i) => vid(`t${i}`, `2026-12-0${i}`, 3000 + i * 100, { series: 'Tutorials', card: i === 3 ? card : null })),
    ...[1, 2, 3, 4].map((i) => vid(`p${i}`, `2026-11-0${i}`, 1200, { series: 'Tutorials' })),
    ...[1, 2, 3].map((i) => vid(`d${i}`, `2026-12-0${i}`, 500, { series: 'Day in my life' })),
    ...[1, 2].map((i) => vid(`e${i}`, `2026-11-0${i}`, 800, { series: 'Day in my life' })),
  ];
  const g = growth(vs, today);
  assert.deepEqual(g.changes.map((c) => c.text), ['Tutorials: median views up from 1.2K to 3.2K, 3 posts.']);
  assert.deepEqual(g.top.views[0].card, card);
  assert.equal(g.top.views[1].card, null);
});
