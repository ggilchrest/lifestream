import assert from 'node:assert/strict';
import test from 'node:test';
import {isMessageReaction} from '../src/message-reaction.ts';

test('one exact emoji including joined and toned sequences', () => {
  for (const value of ['\u{1F469}\u{1F3FD}\u200D\u{1F4BB}', '\u{1F914}', '\u2764\uFE0F', '\u{1F1FA}\u{1F1F8}', '1\uFE0F\u20E3']) {
    assert.equal(isMessageReaction(value), true, value);
  }
});
test('non-emoji text, multiple emoji, whitespace and malformed sequences are rejected', () => {
  for (const value of [null, undefined, '', 'hello', '1', '🙂🙂', '🙂\n', ' 🙂', '🙂 ', '\u200D', '\u{1F469}\u200D', '\uD800']) {
    assert.equal(isMessageReaction(value), false, String(value));
  }
});
