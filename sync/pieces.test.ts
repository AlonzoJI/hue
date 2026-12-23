import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fakeCloud } from './fakeCloud';
import { memoryStore } from './memoryStore';
import { push, saveLocally } from './engine';
import { recordingFromCloud, sessionRow, textRow, wordId } from './mapping';
import { PRIVATE_TEXTS, sampleRecording } from './sampleRecording';
import { validateRows } from '../account/exportData';
import { textSchema } from './cloud';
import type { Recording, SentencePiece } from '../types';

// Sentence pieces follow the same privacy setting as example sentences: they leave the device only
// inside the texts row, which is only sent while the person has turned text sync on.

const USER = '00000000-0000-0000-0000-000000000003';
const A = '2026-12-18T09:00:00.000Z';

// Every meaning and note is distinct, so a test can look for each one in a payload.
const PIECES: SentencePiece[] = [
  { text: 'Mi abuela ', meaning: 'piece meaning one', note: 'piece note one' },
  { text: 'guardaba ', meaning: 'piece meaning two', note: 'piece note two' },
  { text: 'todo ', meaning: 'piece meaning three', note: '' },
  { text: 'en la ', meaning: 'piece meaning four', note: 'piece note four' },
  { text: 'nevera.', meaning: 'piece meaning five', note: 'piece note five' },
];
const PIECE_TEXTS = PIECES.flatMap(piece => [piece.meaning, piece.note]).filter(Boolean);

const withPieces = (id = A): Recording => {
  const rec = sampleRecording(id);
  return { ...rec, feedback: { ...rec.feedback, gaps: rec.feedback.gaps!.map(gap => ({ ...gap, pieces: PIECES })) } };
};

describe('sentence pieces and the cloud', () => {
  it('the sample sentence and pieces agree', () => {
    assert.equal(PIECES.map(piece => piece.text).join(''), PRIVATE_TEXTS.example);
  });

  it('sends nothing about pieces while text sync is off', async () => {
    const store = memoryStore();
    const fake = fakeCloud();
    await saveLocally(store, [withPieces()], A);
    await push(store, fake.cloud, USER, false);
    assert.equal(fake.sessions.size, 1, 'the session itself did go up');
    assert.equal(fake.texts.size, 0);
    const everything = JSON.stringify([...fake.sessions.values(), ...fake.words.values(), ...fake.recalls.values(), ...fake.texts.values()]);
    for (const text of PIECE_TEXTS) assert.ok(!everything.includes(text), `the cloud holds "${text}"`);
    assert.ok(!everything.includes('pieces'));
    assert.ok(!everything.includes(PRIVATE_TEXTS.example));
  });

  it('sends pieces only inside the texts row once text sync is on', async () => {
    const store = memoryStore();
    const fake = fakeCloud();
    await saveLocally(store, [withPieces()], A);
    await push(store, fake.cloud, USER, true);
    const texts = JSON.stringify([...fake.texts.values()]);
    for (const text of PIECE_TEXTS) assert.ok(texts.includes(text), `the texts row is missing "${text}"`);
    const rest = JSON.stringify([...fake.sessions.values(), ...fake.words.values(), ...fake.recalls.values()]);
    for (const text of PIECE_TEXTS) assert.ok(!rest.includes(text), `a non-text row holds "${text}"`);
  });

  it('leaves pieces out of the texts row for gaps that have none', () => {
    const json = JSON.stringify(textRow(sampleRecording(), USER));
    assert.ok(!json.includes('pieces'));
  });

  describe('rebuilt from the cloud', () => {
    const rec = withPieces();
    const row = sessionRow(rec, USER);
    const words = new Map([[wordId('Spanish', 'nevera'), { word: 'Nevera', meaning: 'fridge' }]]);
    const recalls = [{ user_id: USER, language: 'Spanish', word_key: 'nevera', session_client_id: rec.id, kind: 'lost' as const, at: rec.id }];

    it('brings the pieces back with the synced texts', () => {
      const back = recordingFromCloud(row, words, recalls, textRow(rec, USER));
      assert.deepEqual(back.feedback.gaps?.[0].pieces, PIECES);
      assert.equal(back.feedback.gaps?.[0].example, PRIVATE_TEXTS.example);
    });

    it('has no pieces without the texts, like the example', () => {
      const back = recordingFromCloud(row, words, recalls, undefined);
      assert.equal(back.feedback.gaps?.[0].example, '');
      assert.equal(back.feedback.gaps?.[0].pieces, undefined);
      assert.equal('pieces' in back.feedback.gaps![0], false);
    });

    it('drops pieces from the cloud that no longer join into the example', () => {
      const text = textRow(rec, USER);
      const broken = {
        ...text,
        details: { ...text.details, gaps: text.details.gaps.map(gap => ({ ...gap, pieces: gap.pieces!.slice(1) })) },
      };
      const back = recordingFromCloud(row, words, recalls, broken);
      assert.equal(back.feedback.gaps?.[0].example, PRIVATE_TEXTS.example);
      assert.equal('pieces' in back.feedback.gaps![0], false);
    });

    it('drops pieces of the wrong shape from the cloud', () => {
      const text = textRow(rec, USER);
      const odd = {
        ...text,
        details: { ...text.details, gaps: text.details.gaps.map(gap => ({ ...gap, pieces: 'not a list' as unknown as SentencePiece[] })) },
      };
      const back = recordingFromCloud(row, words, recalls, odd);
      assert.equal('pieces' in back.feedback.gaps![0], false);
    });
  });

  it('keeps pieces in an exported texts row, like the examples', () => {
    const text = { ...textRow(withPieces(), USER), updated_at: A };
    const { valid, skipped } = validateRows('session_texts', [text], USER);
    assert.equal(skipped, 0);
    const exported = JSON.stringify(valid);
    for (const text of PIECE_TEXTS) assert.ok(exported.includes(text));
    assert.ok(exported.includes(PRIVATE_TEXTS.example));
  });
});

describe('reading texts back from the cloud', () => {
  it('keeps the pieces through the read check, so the rebuild can use them', () => {
    const row = textRow(withPieces(), USER);
    const read = textSchema.parse(JSON.parse(JSON.stringify(row)));
    assert.deepEqual(read.details.gaps.map(gap => gap.pieces), row.details.gaps.map(gap => gap.pieces));
  });
});
