import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seriesIn, seriesKeyOf, seriesOf, COLORS } from './series.ts';
import { COLORS as BOARD_COLORS } from './board.ts';

test('series and board stages share one palette', () => { assert.deepEqual([...COLORS], [...BOARD_COLORS]); });

test('series: none saved is an empty list, a broken record is repaired', () => {
  assert.deepEqual(seriesOf(null), []);
  assert.deepEqual(seriesOf({ list: [{ name: ' Day in the life ', emoji: '🎬', color: 'nope' }, { name: '' }, { key: 'day-in-the-life', name: 'Twice' }] }), [{ key: 'day-in-the-life', name: 'Day in the life', emoji: '🎬', color: 'gray' }]);
});

test('series: found by key or by name, any case', () => {
  const list = seriesOf({ list: [{ name: 'Tutorials', color: 'blue' }, { name: 'Day in the life' }] });
  assert.equal(seriesKeyOf(list, 'tutorials'), 'tutorials');
  assert.equal(seriesKeyOf(list, 'DAY IN THE LIFE'), 'day-in-the-life');
  assert.equal(seriesKeyOf(list, 'Skits'), '');
  assert.equal(seriesKeyOf(list, ''), '');
});

test('series: a rename keeps the key, new ones get one, bad input is refused', () => {
  const now = seriesOf({ list: [{ name: 'Tutorials', emoji: '📚', color: 'blue' }] });
  const got = seriesIn(now, [{ key: 'tutorials', name: 'How to' }, 'Vlogs', { name: 'Skits', emoji: '🎭', color: 'pink' }]);
  assert.ok('list' in got);
  assert.deepEqual(got.list, [{ key: 'tutorials', name: 'How to', emoji: '📚', color: 'blue' }, { key: 'vlogs', name: 'Vlogs', emoji: '', color: 'gray' }, { key: 'skits', name: 'Skits', emoji: '🎭', color: 'pink' }]);
  assert.deepEqual(seriesIn(now, []), { list: [] });
  assert.ok('error' in seriesIn(now, 'Vlogs'));
  assert.ok('error' in seriesIn(now, [{ name: '' }]));
  assert.ok('error' in seriesIn(now, [{ name: 'A' }, { name: 'a' }]));
  assert.ok('error' in seriesIn(now, [{ name: 'A', color: 'chartreuse' }]));
});
