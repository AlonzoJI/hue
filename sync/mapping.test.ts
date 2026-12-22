import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { recallRow, recallsFromRecording, recordingFromCloud, sessionRow, textRow, wordId, wordKeyOf, wordRow, wordsFromRecording } from './mapping';
import { PRIVATE_TEXTS, sampleRecording } from './sampleRecording';

const USER = '00000000-0000-0000-0000-000000000001';
const NOW = '2026-12-21T10:00:00.000Z';

describe('cloud rows from a Recording', () => {
  const rec = sampleRecording();
  const words = wordsFromRecording(rec, NOW);
  const known = new Set([wordId('Spanish', 'abuela'), ...words.map(w => w.key)]);
  const recalls = recallsFromRecording(rec, known);
  const payloads = {
    sessions: sessionRow(rec, USER),
    words: words.map(w => wordRow(w, USER)),
    recalls: recalls.map(r => recallRow(r, USER)),
  };

  for (const [table, payload] of Object.entries(payloads)) {
    it(`keeps every private text out of ${table}`, () => {
      const json = JSON.stringify(payload);
      for (const [name, text] of Object.entries(PRIVATE_TEXTS)) {
        assert.ok(!json.includes(text), `${table} contains the ${name}`);
      }
      // No single word of the transcript that is not Hue's own word either.
      assert.ok(!json.includes('boleros'));
    });
  }

  it('builds the sessions row from scores, metrics, practice words and the strip shape', () => {
    const row = payloads.sessions;
    assert.equal(row.client_id, rec.id);
    assert.equal(row.recorded_at, rec.id);
    assert.equal(row.overall_score, 68);
    assert.equal(row.topic_id, 'food');
    assert.equal(row.duration_seconds, 41.2);
    assert.equal(row.target_wpm, 17.5);
    assert.deepEqual(row.challenge_words, [{ word: 'abuela', used: true }, { word: 'receta', used: false }]);
    assert.equal(row.strip_lengths.length, row.strip_lost.length);
    assert.equal(row.strip_lengths.length, 13);
    assert.deepEqual(row.strip_lost.map((lost, i) => (lost ? i : -1)).filter(i => i >= 0), [8, 9]);
    assert.deepEqual(Object.keys(row).filter(key => /transcript|feedback|kept|said|example|background/.test(key)), []);
  });

  it('makes one word per gap, keyed in NFC lowercase', () => {
    assert.equal(words.length, 1);
    assert.equal(words[0].wordKey, 'nevera');
    assert.equal(words[0].word, 'Nevera');
    assert.equal(words[0].meaning, 'refrigerator');
    assert.equal(wordKeyOf(' Ca\u0301ncer '), 'cáncer');
  });

  it('records lost for each gap and used only for words the person already has', () => {
    assert.deepEqual(recalls.map(r => `${r.wordKey}:${r.kind}`).sort(), ['abuela:used', 'nevera:lost']);
    const withoutAbuela = recallsFromRecording(rec, new Set(words.map(w => w.key)));
    assert.deepEqual(withoutAbuela.map(r => `${r.wordKey}:${r.kind}`), ['nevera:lost']);
  });

  it('puts what was said and the written feedback only in the texts row', () => {
    const json = JSON.stringify(textRow(rec, USER));
    for (const name of ['transcription', 'said', 'example', 'quote', 'note', 'grammar', 'practice'] as const) {
      assert.ok(json.includes(PRIVATE_TEXTS[name]), `texts row is missing the ${name}`);
    }
    assert.ok(!json.includes(PRIVATE_TEXTS.name));
    assert.ok(!json.includes(PRIVATE_TEXTS.variety));
  });
});

describe('a Recording from a cloud row', () => {
  const rec = sampleRecording();
  const row = sessionRow(rec, USER);
  const words = new Map([[wordId('Spanish', 'nevera'), { word: 'Nevera', meaning: 'fridge' }]]);
  const recalls = [{ user_id: USER, language: 'Spanish', word_key: 'nevera', session_client_id: rec.id, kind: 'lost' as const, at: rec.id }];

  it('rebuilds scores, prompt, gaps and the strip without the transcript', () => {
    const back = recordingFromCloud(row, words, recalls, undefined);
    assert.equal(back.id, rec.id);
    assert.equal(back.transcription, '');
    assert.equal(back.prompt, rec.prompt);
    assert.equal(back.feedback.grammar.score, 72);
    assert.equal(back.feedback.grammar.feedback, '');
    assert.deepEqual(back.feedback.gaps, [{ word: 'Nevera', meaning: 'fridge', said: '', example: '' }]);
    assert.deepEqual(back.stripShape, { lengths: row.strip_lengths, lost: row.strip_lost });
    assert.equal(back.metrics?.topicId, 'food');
    assert.equal(back.background, undefined);
  });

  it('fills in texts when they were synced', () => {
    const back = recordingFromCloud(row, words, recalls, textRow(rec, USER));
    assert.equal(back.transcription, rec.transcription);
    assert.equal(back.feedback.gaps?.[0].said, PRIVATE_TEXTS.said);
    assert.equal(back.feedback.kept?.[0].quote, PRIVATE_TEXTS.quote);
  });

  it('sends the same strip shape again for a session that came without its transcript', () => {
    const back = recordingFromCloud(row, words, recalls, undefined);
    const again = sessionRow(back, USER);
    assert.deepEqual(again.strip_lengths, row.strip_lengths);
    assert.deepEqual(again.strip_lost, row.strip_lost);
  });
});
