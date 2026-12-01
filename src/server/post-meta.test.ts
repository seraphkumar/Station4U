import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captionHook, coverHookText } from './post-meta.ts';

test('caption fallback drops hashtags and skips tag-only lines', () => {
  assert.equal(captionHook('#caraoke #fyp\nwait for it #viral'), 'wait for it');
  assert.equal(captionHook('#caraoke #fyp'), '');
  assert.equal(captionHook('I said what I said'), 'I said what I said');
});

test('a hook read off a cover is one clean line, NONE is nothing', () => {
  assert.equal(coverHookText('"If I stop trying to figure\n those moments out"'), 'If I stop trying to figure those moments out');
  assert.equal(coverHookText('NONE'), '');
  assert.equal(coverHookText('None.'), '');
  assert.equal(coverHookText('Text: wait for it'), 'wait for it');
  assert.equal(coverHookText(''), '');
});
