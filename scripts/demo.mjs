// Sample data for trying the Station on this computer: npm run demo, then npm run preview.
//
// Fills the LOCAL database only (never the live one) with a made-up student creator: 24 videos over the
// last 60 days, each on two or three apps (TikTok, Instagram, YouTube), in three series, and 11 CMS
// cards across the stages. Five cards sit in Posted with the hook of a post: four link themselves the
// first time the page reads, one is linked by hand. The numbers grow over the two months, so the Growth
// tab has a trend to show. No covers.
//
// Everything it writes has "demo" in its id, so running it again replaces it, and
//   npm run demo -- --clear
// takes it all out again. Your own local records are left alone; your own series list is kept aside
// while the demo's is in place and comes back with --clear.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
if (args.includes('--remote')) { console.error('demo: sample data only goes in the local database. Nothing was written.'); process.exit(1); }
const clear = args.includes('--clear');
// --demo-site: the public demo Station (wrangler.demo.jsonc, a Worker and database of its own with DEMO set),
// never the owner's own Station.
const site = args.includes('--demo-site');
const where = site ? ['-c', 'wrangler.demo.jsonc', '--remote'] : ['--local'];

const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const json = (o) => q(JSON.stringify(o));
const now = new Date();
const nowIso = now.toISOString();
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const CLEAR = [
  "DELETE FROM station_social WHERE post_id LIKE 'demo-%';",
  "DELETE FROM station_docs WHERE id LIKE 'demo-%' OR id LIKE '%:demo-%';",
  // The demo's series list goes, and the owner's own list (kept aside while the demo ran) comes back.
  "DELETE FROM station_docs WHERE collection = 'config' AND id = 'series' AND json_extract(data, '$.demo') = 1;",
  "INSERT INTO station_docs (collection, id, data, updated_at) SELECT 'config', 'series', data, updated_at FROM station_docs WHERE collection = 'config' AND id = 'series-before-demo' AND NOT EXISTS (SELECT 1 FROM station_docs WHERE collection = 'config' AND id = 'series');",
  "DELETE FROM station_docs WHERE collection = 'config' AND id = 'series-before-demo';",
  "DELETE FROM station_runs WHERE detail = 'Sample data (npm run demo)';",
];

// A steady random, so every run makes the same numbers.
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const between = (a, b) => a + (b - a) * rand();

const SERIES = [
  { key: 'study-hacks', name: 'Study hacks', emoji: '📚', color: 'blue' },
  { key: 'campus-life', name: 'Campus life', emoji: '☀️', color: 'orange' },
  { key: 'dorm-cooking', name: 'Dorm cooking', emoji: '🍳', color: 'green' },
];
const HOOKS = [
  ['The 2 minute rule that saved my finals', 'Stop highlighting your textbook', 'How I study 4 hours without my phone', 'The note taking method nobody taught you',
    'Active recall in 60 seconds', 'Why rereading your notes is a trap', 'My exact finals week schedule', 'This app locks my phone so I can study'],
  ['Things nobody tells you about freshman year', 'Rating every study spot on campus', 'A day in my life as a film student', 'What I spend in a week at college',
    'The best free things on campus', 'POV: your 8am got cancelled', 'Asking seniors their biggest regret', 'Packing for a weekend home'],
  ['Dorm ramen but make it fancy', '3 meals with one rice cooker', 'Microwave mug cake in 90 seconds', 'Cheapest healthy lunch I can make',
    'Dining hall hack: build a better bowl', 'Breakfast burritos for the whole week', 'Cooking with only a kettle', 'Late night snack under 2 dollars'],
];
const TAGS = ['#studytok #college #studytips', '#college #campuslife #dayinmylife', '#dormcooking #collegefood #easyrecipes'];
// How each series grows from the first month to the second: study hacks take off, campus life climbs a
// little, dorm cooking slips.
const BASE = [[1300, 5200], [1000, 2400], [1500, 1050]];

const social = [], stats = [], videos = [];
for (let i = 0; i < 24; i++) {
  const s = i % 3, k = Math.floor(i / 3), hook = HOOKS[s][k];
  const daysAgo = Math.max(1, Math.round(58 - i * 2.5));
  const day = new Date(now); day.setDate(day.getDate() - daysAgo); day.setHours(16, 30, 0, 0);
  const late = daysAgo < 30, [a, b] = BASE[s];
  const ttViews = Math.round((late ? b : a) * between(0.55, 1.6) * (daysAgo <= 2 ? 0.45 : 1));
  // Most videos go up on all three apps; every fourth one skips YouTube.
  const apps = i % 4 === 3 ? ['tt', 'ig'] : ['tt', 'ig', 'yt'];
  const share = late && s === 0 ? between(1.6, 3.2) : between(0.4, 1.6);
  const skipBase = late && s === 0 ? 31 : late ? 40 : 46;
  const ids = {};
  for (const plat of apps) {
    const n = String(i + 1).padStart(2, '0'), id = `demo-${plat}-${n}`;
    ids[plat] = id;
    const views = Math.round(ttViews * (plat === 'tt' ? 1 : plat === 'ig' ? between(0.35, 0.6) : between(0.2, 0.4)));
    const at = new Date(day.getTime() + (plat === 'ig' ? 6 : plat === 'yt' ? 14 : 0) * 60_000);
    const provider = { tt: 'tiktok', ig: 'instagram', yt: 'youtube' }[plat];
    const length = Math.round(between(14, 42));
    const p = {
      id, url: '', caption: `${hook}\n${TAGS[s]}`, createdAt: at.toISOString(),
      views, likes: Math.round(views * between(0.04, 0.09)), comments: Math.round(views * between(0.003, 0.01)),
      shares: Math.round(views * share / 100), saves: Math.round(views * between(0.005, 0.02)), reach: null, duration: length,
      skipRate: Math.round((skipBase + between(-7, 9) + (plat === 'yt' ? 8 : 0)) * 10) / 10,
      avgWatch: plat === 'tt' ? null : Math.round(length * between(0.35, 0.7) * 10) / 10,
      ret5: plat === 'yt' ? Math.round(between(38, 62)) : null,
      type: plat === 'yt' ? 'short' : 'video',
    };
    social.push({ provider, id, data: p, fetched: nowIso });
    stats.push({ id: `${plat}:${id}`, data: { plat, postId: id, date: ymd(at), series: SERIES[s].key, updatedAt: nowIso } });
  }
  videos.push({ i, s, hook, date: day, ids });
}

// The board. Posted cards carry the hook of a real post: four link themselves when the page first
// reads (post left empty), one is linked by hand (its hook was reworded after posting).
const later = (n) => { const d = new Date(now); d.setDate(d.getDate() + n); return ymd(d); };
const v = (i) => videos[i];
const cards = [
  { id: 'demo-k01', status: 'posted', emoji: '📚', title: 'Finals week schedule', hook: v(18).hook, posting: ymd(v(18).date), priority: 'high',
    script: 'Open on the calendar, zoomed in.\nVO: "This is my exact finals week schedule."\n1. Two hard subjects a day, never three.\n2. 50 minutes on, 10 off, phone in another room.\n3. Last hour of the night is only active recall, no new material.\nEnd: "Save this for your finals."',
    caption: 'My exact finals week schedule. Save it for yours.', notes: 'Talk fast, cut every pause.' },
  { id: 'demo-k02', status: 'posted', emoji: '⏱️', title: 'Active recall', hook: v(12).hook, posting: ymd(v(12).date),
    script: 'Hold up a page of notes.\nVO: "Active recall in 60 seconds."\nCover the page, say everything you remember out loud, then check.\nShow the gaps in red.\nEnd: "That is it. Do it tonight."',
    caption: 'Active recall in 60 seconds' },
  { id: 'demo-k03', status: 'posted', emoji: '📵', title: 'Phone lock app', hook: v(21).hook, posting: ymd(v(21).date),
    script: 'Screen record the app locking the phone.\nVO: "This app locks my phone so I can study."\nShow the timer, then me at the desk, then the unlocked screen 2 hours later.',
    caption: 'This app locks my phone so I can study' },
  { id: 'demo-k04', status: 'posted', emoji: '🍜', title: 'Fancy ramen', hook: v(2).hook, posting: ymd(v(2).date), script: '', caption: 'Dorm ramen but make it fancy' },
  { id: 'demo-k05', status: 'posted', emoji: '🪑', title: 'Study spot ratings', hook: 'I rated every study spot on campus', posting: ymd(v(4).date), post: `tt:${v(4).ids.tt}`,
    script: 'Walk into each spot, show it for 2 seconds, then the score on screen.\nLibrary 3rd floor: 9.\nStudent center: 4, too loud.\nThe garden: 8 until it rains.',
    notes: 'Linked by hand: the hook on the card was reworded after it went up.' },
  { id: 'demo-k06', status: 'editing', emoji: '🧠', title: 'Spaced repetition', hook: 'You forget 70% of a lecture in a day', posting: later(2), priority: 'high',
    script: 'Graph of the forgetting curve drawn on a whiteboard.\nVO: "You forget 70% of a lecture in a day. Here is the fix."\nShow the review days: 1, 3, 7, 14.' },
  { id: 'demo-k07', status: 'production', emoji: '🎒', title: 'What is in my bag', hook: 'Everything in my bag as a film student', posting: later(4) },
  { id: 'demo-k08', status: 'scripted', emoji: '🥗', title: 'Meal prep Sunday', hook: '5 lunches for 15 dollars', posting: later(6), priority: 'medium',
    script: 'Receipt first: $15.20.\nThen the five boxes, one by one, with the price of each on screen.' },
  { id: 'demo-k09', status: 'greenlit', emoji: '🎓', title: 'Asking professors', hook: 'Asking professors how they studied in college', priority: 'medium' },
  { id: 'demo-k10', status: 'ideas', emoji: '☕', title: 'Rating campus coffee', hook: '' },
  { id: 'demo-k11', status: 'ideas', emoji: '📝', title: 'Blank page fear', hook: 'How to start an essay when you have nothing' },
].map((c, n) => ({ ...c, order: n, createdAt: nowIso, updatedAt: nowIso, comments: ['', ''] }));

const sql = [...CLEAR];
if (!clear) {
  for (const r of social) sql.push(`INSERT INTO station_social (provider, post_id, data, fetched_at) VALUES (${q(r.provider)}, ${q(r.id)}, ${json(r.data)}, ${q(r.fetched)});`);
  for (const r of stats) sql.push(`INSERT INTO station_docs (collection, id, data, updated_at) VALUES ('poststats', ${q(r.id)}, ${json(r.data)}, ${q(nowIso)});`);
  for (const { id, ...c } of cards) sql.push(`INSERT INTO station_docs (collection, id, data, updated_at) VALUES ('cards', ${q(id)}, ${json(c)}, ${q(nowIso)});`);
  // An own series list is kept aside as config/series-before-demo while the demo's is in place.
  sql.push("INSERT INTO station_docs (collection, id, data, updated_at) SELECT 'config', 'series-before-demo', data, updated_at FROM station_docs WHERE collection = 'config' AND id = 'series';");
  sql.push(`INSERT OR REPLACE INTO station_docs (collection, id, data, updated_at) VALUES ('config', 'series', ${json({ list: SERIES, demo: 1 })}, ${q(nowIso)});`);
  sql.push(`INSERT INTO station_runs (kind, started_at, finished_at, status, detail) VALUES ('social', ${q(nowIso)}, ${q(nowIso)}, 'ok', 'Sample data (npm run demo)');`);
}

const dir = mkdtempSync(join(tmpdir(), 'station-demo-'));
const file = join(dir, 'demo.sql');
writeFileSync(file, sql.join('\n') + '\n');
const run = (cmd) => execFileSync('npx', cmd, { stdio: ['ignore', 'pipe', 'pipe'] });
try {
  run(['wrangler', 'd1', 'migrations', 'apply', 'DB', ...where]);
  run(['wrangler', 'd1', 'execute', 'DB', ...where, `--file=${file}`]);
} catch (e) {
  console.error('demo: the local database could not be written.\n' + String(e.stderr || e.message).split('\n').slice(-6).join('\n'));
  process.exit(1);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(clear
  ? 'demo: sample data taken out of the local database.'
  : `demo: ${videos.length} sample videos (${social.length} posts), ${cards.length} cards and 3 series are in the local database.\nNext: npm run preview, then open http://localhost:8787/station\nTake them out again with: npm run demo -- --clear`);
