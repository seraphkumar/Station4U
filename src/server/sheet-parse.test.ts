import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { linkInfo, num, parseCsv, parseSheet, pct, seconds, when } from './sheet-parse.ts';

test('csv: quoted cells keep commas, quotes and line breaks', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","say ""hi""\nnow"\n'), [['a', 'b'], ['x, y', 'say "hi"\nnow']]);
});

test('numbers as a Sheet shows them', () => {
  assert.equal(num('1,234'), 1234);
  assert.equal(num('12.5K'), 12500);
  assert.equal(num('1.2M'), 1200000);
  assert.equal(num('45%'), 45);
  assert.equal(num(''), null);
  assert.equal(num('n/a'), null);
  assert.equal(seconds('0:23'), 23);
  assert.equal(seconds('1:05'), 65);
  assert.equal(seconds('14'), 14);
  assert.equal(pct('38%'), 38);
  assert.equal(pct('38.5'), 38.5);
  assert.equal(pct('0.38'), 38);
  assert.equal(pct('0'), 0);
  assert.equal(pct('4700%'), null);
  assert.equal(pct(''), null);
});

test('links name the app and the post', () => {
  assert.deepEqual(linkInfo('https://www.tiktok.com/@me/video/7300000000000000001?is_from_webapp=1'), { provider: 'tiktok', id: '7300000000000000001', photo: false });
  assert.deepEqual(linkInfo('https://www.tiktok.com/@me/photo/7300000000000000002'), { provider: 'tiktok', id: '7300000000000000002', photo: true });
  assert.deepEqual(linkInfo('https://www.instagram.com/reel/Cexample123/'), { provider: 'instagram', id: 'Cexample123' });
  assert.deepEqual(linkInfo('https://youtube.com/shorts/abcdEFGH123?feature=share'), { provider: 'youtube', id: 'abcdEFGH123' });
  assert.deepEqual(linkInfo('https://youtu.be/abcdEFGH123'), { provider: 'youtube', id: 'abcdEFGH123' });
  assert.deepEqual(linkInfo('https://www.youtube.com/watch?v=abcdEFGH123'), { provider: 'youtube', id: 'abcdEFGH123' });
  assert.equal(linkInfo('https://example.com/video/1'), null);
  assert.equal(linkInfo('not a link'), null);
});

test('dates are read in the Station time zone', () => {
  assert.equal(when('2026-11-21', '6:30 PM', 'America/Los_Angeles'), '2026-11-22T02:30:00.000Z');
  assert.equal(when('11/21/2026', '18:30', 'America/Los_Angeles'), '2026-11-22T02:30:00.000Z');
  assert.equal(when('7/4/2026 9:05 am', '', 'America/New_York'), '2026-07-04T13:05:00.000Z');
  // No time: noon, so the day never slips.
  assert.equal(when('2026-11-21', '', 'America/Los_Angeles'), '2026-11-21T20:00:00.000Z');
  // Day first when it can only be that; a dot works like a slash.
  assert.equal(when('28/11/2026', '', 'America/Los_Angeles'), '2026-11-28T20:00:00.000Z');
  assert.equal(when('28.11.2026', '', 'America/Los_Angeles'), '2026-11-28T20:00:00.000Z');
  assert.equal(when('', '', 'America/Los_Angeles'), null);
  assert.equal(when('soon', '', 'America/Los_Angeles'), null);
});

test('the template parses into one post per row', () => {
  const { posts, notes, header } = parseSheet(readFileSync(new URL('../../sheet-template.csv', import.meta.url), 'utf8'));
  assert.equal(header, true);
  assert.deepEqual(notes, []);
  assert.deepEqual(posts.map((p) => `${p.provider}:${p.id}`), ['tiktok:7300000000000000001', 'instagram:Cexample123', 'youtube:abcdEFGH123']);
  const tt = posts[0];
  assert.equal(tt.views, 1200);
  assert.equal(tt.skipRate, 38);
  assert.equal(tt.ret5, 55);
  assert.equal(tt.duration, 14);
  assert.equal(tt.caption, 'the text on screen in the first second\n#yourtag');
  assert.equal(tt.createdAt, '2026-11-22T02:30:00.000Z');
  assert.equal(posts[2].saves, null);
  assert.equal(posts[2].type, 'short');
  assert.match(posts[2].cover ?? '', /i\.ytimg\.com\/vi\/abcdEFGH123/);
});

test('bad rows are left out with a reason, renamed headers still match', () => {
  const csv = ['My posts', 'URL,Date,Plays,Skip Rate', 'https://www.tiktok.com/@me/video/1,2026-11-20,"1,500",40%', ',2026-11-20,5,', 'https://example.com/x,2026-11-20,5,', 'https://www.tiktok.com/@me/video/2,someday,5,', 'https://www.tiktok.com/@me/video/1,2026-11-20,9,'].join('\n');
  const { posts, notes } = parseSheet(csv);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].views, 1500);
  assert.equal(posts[0].skipRate, 40);
  assert.equal(notes.length, 4);
  assert.equal(parseSheet('a,b\n1,2').header, false);
});

test('a Sheet as people really keep it: title row, blank rows, formatted cells', () => {
  const csv = ['My posts,,,,', '', 'URL,Date,Plays,Skip Rate,Duration', 'https://youtu.be/abcdEFGH123,11/21/2026,430,4700%,0:00', '', ',2026-11-26,5,,', 'https://www.tiktok.com/@me/photo/3,28/11/2026,300,,'].join('\n');
  const { posts, notes } = parseSheet(csv);
  assert.deepEqual(posts.map((p) => [p.provider, p.id, p.skipRate ?? null, p.duration]), [['youtube', 'abcdEFGH123', null, null], ['tiktok', '3', null, 0]]);
  // The note names the row as numbered in the Sheet, blank rows counted.
  assert.deepEqual(notes, ['Row 6: no link, left out.']);
});
