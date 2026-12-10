import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardIn, boardOf, cardIn, cardOf, inStage, link, matchCardPosts, orderAt, plainWords, DEFAULT_BOARD, type Card } from './board.ts';

test('board: no record is the template, a broken one is repaired', () => {
  assert.deepEqual(boardOf(null), DEFAULT_BOARD);
  assert.equal(boardOf(null).stages.length, 8);
  const b = boardOf({ title: '  My plan ', emoji: '', stages: [{ name: 'Ideas', color: 'nope' }, { name: '' }, { key: 'ideas', name: 'Twice' }, { name: 'Done', color: 'green' }] });
  assert.equal(b.title, 'My plan');
  assert.equal(b.emoji, '');
  assert.deepEqual(b.stages, [{ key: 'ideas', name: 'Ideas', color: 'gray' }, { key: 'done', name: 'Done', color: 'green' }]);
});

test('board: renaming and reordering keep keys, new stages get one, bad input is refused', () => {
  const got = boardIn(DEFAULT_BOARD, { title: 'Plan', stages: [{ key: 'posted', name: 'Live' }, { name: 'Hook/Ideas' }, { name: 'Parked', color: 'red' }] });
  assert.ok('board' in got);
  assert.deepEqual(got.board.stages, [{ key: 'posted', name: 'Live', color: 'pink' }, { key: 'ideas', name: 'Hook/Ideas', color: 'gray' }, { key: 'parked', name: 'Parked', color: 'red' }]);
  assert.equal(got.board.title, 'Plan');
  assert.equal(got.board.emoji, '🚀');
  assert.ok('error' in boardIn(DEFAULT_BOARD, { stages: [] }));
  assert.ok('error' in boardIn(DEFAULT_BOARD, { stages: [{ name: 'A', color: 'chartreuse' }] }));
  assert.ok('error' in boardIn(DEFAULT_BOARD, { title: '  ' }));
  assert.ok('error' in boardIn(DEFAULT_BOARD, { stages: [{ key: 'ideas', name: 'A' }, { key: 'ideas', name: 'B' }] }));
  // Two new stages with the same name get different keys.
  const two = boardIn(DEFAULT_BOARD, { stages: ['Later', { name: 'Later!' }] });
  assert.ok('board' in two);
  assert.deepEqual(two.board.stages.map((s) => s.key), ['later', 'later-2']);
});

test('links: web links only', () => {
  assert.equal(link('drive.google.com/drive/folders/abc'), 'https://drive.google.com/drive/folders/abc');
  assert.equal(link('https://www.tiktok.com/t/Zabc/'), 'https://www.tiktok.com/t/Zabc/');
  assert.equal(link(''), '');
  assert.equal(link('javascript:alert(1)'), null);
  assert.equal(link('not a link'), null);
});

test('card: a change is checked field by field', () => {
  const ok = cardIn({ title: '  Bad AI video  ', status: 'Greenlit Concepts', priority: 'High', posting: '2026-02-18', example: 'tiktok.com/t/Zabc', comments: ['first'] }, DEFAULT_BOARD);
  assert.ok('fields' in ok);
  assert.deepEqual(ok.fields, { title: 'Bad AI video', status: 'greenlit', priority: 'high', posting: '2026-02-18', example: 'https://tiktok.com/t/Zabc', comments: ['first', ''] });
  assert.deepEqual((cardIn({ priority: '', posting: '' }, DEFAULT_BOARD) as { fields: Partial<Card> }).fields, { priority: '', posting: '' });
  for (const bad of [{ title: ' ' }, { status: 'nowhere' }, { priority: 'urgent' }, { posting: 'Feb 18' }, { posting: '2026-13-40' }, { assets: 'javascript:alert(1)' }, { comments: ['a', 'b', 'c'] }, { order: 'first' }]) {
    assert.ok('error' in cardIn(bad, DEFAULT_BOARD), JSON.stringify(bad));
  }
});

test('card: a stored record is made safe to draw', () => {
  const c = cardOf({ id: 'k1', title: 'x', status: 'gone-stage', priority: 'urgent', posting: 'soon', assets: 'javascript:alert(1)', comments: 'no', order: 'a' }, DEFAULT_BOARD);
  assert.equal(c.status, 'ideas');
  assert.equal(c.priority, '');
  assert.equal(c.posting, '');
  assert.equal(c.assets, '');
  assert.deepEqual(c.comments, ['', '']);
  assert.equal(c.order, 0);
});

test('order: a card lands between its neighbors', () => {
  const mk = (id: string, order: number): Card => cardOf({ id, title: id, status: 'ideas', order }, DEFAULT_BOARD);
  const col = inStage([mk('b', 2), mk('a', 1), mk('c', 3), { ...mk('z', 0), status: 'posted' }], 'ideas');
  assert.deepEqual(col.map((c) => c.id), ['a', 'b', 'c']);
  assert.equal(orderAt(col, 0), 0);
  assert.equal(orderAt(col, 1), 1.5);
  assert.equal(orderAt(col, 3), 4);
  assert.equal(orderAt(col, 99), 4);
  assert.equal(orderAt([], 0), 0);
});

test('card post: a post key, none, or empty; anything else is refused', () => {
  assert.equal(cardOf({ title: 'x', post: 'tt:123' }, DEFAULT_BOARD).post, 'tt:123');
  assert.equal(cardOf({ title: 'x', post: 'none' }, DEFAULT_BOARD).post, 'none');
  assert.equal(cardOf({ title: 'x', post: 'fb:1' }, DEFAULT_BOARD).post, '');
  assert.equal(cardOf({ title: 'x' }, DEFAULT_BOARD).post, '');
  assert.deepEqual((cardIn({ post: ' ig:abc_1 ' }, DEFAULT_BOARD) as { fields: Partial<Card> }).fields, { post: 'ig:abc_1' });
  assert.deepEqual((cardIn({ post: '' }, DEFAULT_BOARD) as { fields: Partial<Card> }).fields, { post: '' });
  assert.ok('error' in cardIn({ post: 'my video' }, DEFAULT_BOARD));
});

test('card post: a Posted card finds the post that carries its hook, once', () => {
  assert.equal(plainWords('Wait, WHAT?! 😳 Café'), 'wait what cafe');
  const mk = (id: string, o: Record<string, unknown>): Card => cardOf({ id, title: id, status: 'posted', ...o }, DEFAULT_BOARD);
  const posts = [
    { key: 'yt:a', date: '2026-12-01', text: ['Wait what is this study trick'] },
    { key: 'tt:a', date: '2026-12-01', text: ['wait... WHAT is this study trick?! #study'] },
    { key: 'tt:b', date: '2026-11-02', text: ['Wait what is this study trick (part 1)'] },
    { key: 'ig:c', date: '2026-11-20', text: ['', 'My dorm room tour'] },
  ];
  const got = matchCardPosts([
    mk('k1', { hook: 'Wait what is this study trick' }),
    mk('k2', { hook: 'Wait what is this study trick', posting: '2026-11-01' }),
    mk('k3', { title: 'dorm room tour' }),
    mk('k4', { hook: 'Not posted yet', status: 'ideas' }),
    mk('k5', { hook: 'dorm room tour', post: 'none' }),
    mk('k6', { hook: 'Tour' }),
    mk('k7', { hook: 'Something nobody said' }),
  ], posts);
  // k1 takes the newest copy, TikTok first; k2 aims at its posting day; k3 falls back to its title.
  assert.deepEqual(got, { k1: 'tt:a', k2: 'tt:b', k3: 'ig:c' });
  // A post already linked is not taken again.
  assert.deepEqual(matchCardPosts([mk('k1', { hook: 'my dorm room tour' }), mk('k9', { hook: 'x', post: 'ig:c' })], posts), {});
});
