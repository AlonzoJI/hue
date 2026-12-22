import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildStrip, stripBars, tokenize, wordUnits } from './strip';
import type { WordGap } from '../types';

const gap = (said: string, word = 'x'): WordGap => ({ said, word, meaning: 'x', example: word });
const lostWords = (strip: ReturnType<typeof buildStrip>) => strip.filter(w => w.lost).map(w => w.text);

describe('buildStrip', () => {
  it('gives one bar per word and marks every word of a lost phrase', () => {
    const strip = buildStrip('Guardábamos todo en the fridge y al otro día.', [gap('the fridge', 'la refri')], 'es');
    assert.deepEqual(strip.map(w => w.text), ['Guardábamos', 'todo', 'en', 'the', 'fridge', 'y', 'al', 'otro', 'día.']);
    assert.deepEqual(lostWords(strip), ['the', 'fridge']);
  });

  it('matches regardless of case and keeps punctuation out of the length', () => {
    const strip = buildStrip('Compramos MANGOES, ¿sabes?', [gap('mangoes', 'mangos')], 'es');
    assert.deepEqual(lostWords(strip), ['MANGOES,']);
    assert.equal(strip.find(w => w.text === 'MANGOES,')!.units, 7);
    assert.equal(strip.find(w => w.text === '¿sabes?')!.units, 5);
  });

  it('only matches whole words in spaced languages', () => {
    const strip = buildStrip('Me gustan los mangoes y el mango.', [gap('mango')], 'es');
    assert.deepEqual(lostWords(strip), ['mango.']);
  });

  it('marks every place a lost phrase appears', () => {
    const strip = buildStrip('the plug, the plug, ya sabes', [gap('the plug', 'el enchufe')], 'es');
    assert.deepEqual(lostWords(strip), ['the', 'plug,', 'the', 'plug,']);
  });

  it('leaves the strip unmarked when a gap is not in the transcript, or there are no gaps', () => {
    assert.deepEqual(lostWords(buildStrip('Hola a todos', [gap('fridge')], 'es')), []);
    assert.deepEqual(lostWords(buildStrip('Hola a todos', undefined, 'es')), []);
    assert.equal(buildStrip('Hola a todos', [], 'es').length, 3);
  });

  it('drops punctuation that stands alone and handles an empty answer', () => {
    assert.deepEqual(buildStrip('Bueno — ya … sí', [], 'es').map(w => w.text), ['Bueno', 'ya', 'sí']);
    assert.deepEqual(buildStrip('', [], 'es'), []);
    assert.deepEqual(buildStrip('   ', [gap('x')], 'es'), []);
  });

  it('splits Japanese with Intl.Segmenter and marks the lost word inside it', () => {
    const strip = buildStrip('昨日はfridgeを開けた。', [gap('fridge', '冷蔵庫')], 'ja');
    assert.ok(strip.length >= 4, `expected several words, got ${strip.map(w => w.text).join('|')}`);
    assert.deepEqual(lostWords(strip), ['fridge']);
    assert.ok(!strip.some(w => w.text === '。'));
  });

  it('counts wide characters double so Japanese bars are not too short', () => {
    assert.equal(wordUnits('冷蔵庫'), 6);
    assert.equal(wordUnits('fridge'), 6);
    assert.equal(wordUnits('…'), 1);
  });

  it('splits Arabic on spaces and finds an English word in it', () => {
    const strip = buildStrip('كنا نضع الطعام في the fridge كل يوم', [gap('the fridge', 'الثلاجة')], 'ar');
    assert.equal(strip.length, 8);
    assert.deepEqual(lostWords(strip), ['the', 'fridge']);
    assert.equal(wordUnits('الطعام'), 6);
  });

  it('splits Chinese without spaces too', () => {
    const tokens = tokenize('我们把东西放在冰箱里', 'zh-CN');
    assert.ok(tokens.length > 1);
    assert.equal(tokens.map(t => t.text).join(''), '我们把东西放在冰箱里');
  });

  it('keeps accented and combined letters in one word', () => {
    const strip = buildStrip('ñandú e\u0301xito', [], 'es');
    assert.deepEqual(strip.map(w => w.units), [5, 5]);
  });
});

describe('stripBars', () => {
  it('draws from the saved shape when there is no transcript', () => {
    assert.deepEqual(stripBars('', undefined, 'es', { lengths: [3, 6], lost: [false, true] }),
      [{ units: 3, lost: false }, { units: 6, lost: true }]);
  });

  it('prefers the transcript when there is one', () => {
    const bars = stripBars('hola amigo', [gap('amigo')], 'es', { lengths: [1], lost: [false] });
    assert.deepEqual(bars.map(bar => bar.lost), [false, true]);
  });
});
