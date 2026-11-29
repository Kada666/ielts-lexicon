import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import candidates from '../../data/vocabulary.pending.json';
import { Repository } from '../../src/db/database';
import { compareCardRounds, newCardRound, parseCardRound, resumeCursor, updateCardRound } from '../../src/review/cardRound';
import { parseSyncEvent, parseVocabulary } from '../../src/utils/validation';
import { cardUploadDelay, firestoreCode, QUOTA_COOLDOWN_MS } from '../../src/sync/retry';

const catalog = parseVocabulary(candidates).words.slice(0, 20);
const wordIds = catalog.map(word => word.id);

it('gives Firestore quota errors a long cooldown and bounds transient network retries', () => {
  const quotaCode = firestoreCode({ code: 'firestore/resource-exhausted' });
  expect(cardUploadDelay(quotaCode, 1)).toBe(QUOTA_COOLDOWN_MS);
  expect(cardUploadDelay(quotaCode, 10)).toBe(QUOTA_COOLDOWN_MS);
  expect(cardUploadDelay('unavailable', 1)).toBe(4000);
  expect(cardUploadDelay('unavailable', 4)).toBeNull();
  expect(cardUploadDelay('permission-denied', 1)).toBeNull();
});

it('hands off card 19 only once the 18 ratings and remaining vocabulary are available', async () => {
  const desktop = new Repository('round-desktop');
  const phone = new Repository('round-phone');
  await desktop.importWords(catalog);
  await phone.importWords(catalog.slice(0, 18));
  await phone.claimSyncOwner('owner');
  const start = newCardRound(wordIds);
  await desktop.saveCardRound(start);
  for (let index = 0; index < 18; index++) {
    const { card_round } = await desktop.snapshot();
    await desktop.grade(wordIds[index], 'good', 1_000_000 + index, undefined, card_round);
  }
  const saved = await desktop.snapshot();
  const round = parseCardRound(JSON.parse(JSON.stringify(saved.card_round)))!;
  expect(round.cursor).toBe(18);
  expect(Object.keys(round.scores)).toHaveLength(18);
  expect(saved.reviews).toHaveLength(18);
  expect(await phone.receiveCardRound('other-account', round)).toBe(false);
  expect(await phone.receiveCardRound('owner', round)).toBe(false);
  const ratings = saved.reviews.map(review => parseSyncEvent(review)!);
  await phone.mergeReviewEvents(ratings, catalog, 'owner');
  expect(await phone.receiveCardRound('owner', round)).toBe(false);
  await phone.importWords(catalog.slice(18));
  expect(await phone.receiveCardRound('owner', round)).toBe(true);
  expect(await phone.receiveCardRound('owner', round)).toBe(false);
  const received = await phone.snapshot();
  expect(received.reviews.map(review => review.id)).toEqual(saved.reviews.map(review => review.id));
  expect(received.card_round?.word_ids[resumeCursor(received.card_round)]).toBe(wordIds[18]);
  await phone.grade(wordIds[18], 'hard', 1_000_020, undefined, received.card_round);
  await expect(phone.grade(wordIds[18], 'hard', 1_000_021, undefined, received.card_round)).rejects.toThrow('本轮进度已更新');
  expect((await phone.snapshot()).reviews).toHaveLength(19);
  const next = (await phone.snapshot()).card_round!;
  expect(next.cursor).toBe(19);
  const ended = updateCardRound(next, { status: 'ended' });
  await phone.saveCardRound(ended, next);
  expect(await phone.receiveCardRound('owner', round)).toBe(false);
  expect(compareCardRounds(newCardRound(wordIds, ended), ended)).toBeGreaterThan(0);
});

it('keeps a skipped card pending and records completion only after all cards are graded', async () => {
  const repo = new Repository('round-skip');
  await repo.importWords(catalog.slice(0, 2));
  const start = newCardRound(wordIds.slice(0, 2));
  await repo.saveCardRound(start);
  const skipped = updateCardRound(start, { cursor: 1 });
  await repo.saveCardRound(skipped, start);
  await repo.grade(wordIds[1], 'again', 1_000_000, undefined, skipped);
  const pending = (await repo.snapshot()).card_round!;
  expect(resumeCursor(pending)).toBe(0);
  await repo.grade(wordIds[0], 'good', 1_000_001, undefined, pending);
  const completed = (await repo.snapshot()).card_round!;
  expect(completed.status).toBe('finished');
  expect(parseCardRound({ ...completed, scores: { [wordIds[0]]: 'only-one' } })).toBeNull();
  expect(parseCardRound({ ...pending, cursor: -1 })).toBeNull();
});
