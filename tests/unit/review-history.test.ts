import { manualId } from '../../src/review/scheduler';
import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { Timestamp, type CollectionReference, type Firestore } from 'firebase/firestore';
import seed from '../../data/vocabulary.pending.json';
import { Repository } from '../../src/db/database';
import { watchCloudReviewHistory } from '../../src/sync/cloudReviewHistory';
import { parseVocabulary } from '../../src/utils/validation';
import type { ReviewEvent } from '../../src/types';

const sdk = vi.hoisted(() => ({
  probe: vi.fn(),
  baseline: vi.fn(),
  listen: vi.fn(),
  after: vi.fn((value: unknown) => value),
}));
vi.mock('firebase/firestore', async importOriginal => {
  const real = await importOriginal<typeof import('firebase/firestore')>();
  return { ...real, doc: vi.fn(), getDocFromServer: sdk.probe, getDocsFromServer: sdk.baseline,
    waitForPendingWrites: vi.fn().mockResolvedValue(undefined), orderBy: vi.fn(),
    onSnapshot: sdk.listen, query: vi.fn((ref: unknown) => ref), startAt: sdk.after };
});

const owner = 'learner';
const word = parseVocabulary(seed).words[0];
const db = {} as Firestore;
const ref = {} as CollectionReference;
const event = (id: string, at = 9000, word_id = word.id): ReviewEvent =>
  ({ id, word_id, at, grade: 'good', initial_level: word.initial_level });
const snap = (rows: [ReviewEvent, Timestamp?][], server = true) => ({
  metadata: { fromCache: !server, hasPendingWrites: false },
  size: rows.length,
  docs: rows.map(([data, stamp]) => ({
    id: data.id, metadata: { hasPendingWrites: false }, data: () => ({ ...data, received_at: stamp }),
  })),
});
const send = (rows: [ReviewEvent, Timestamp?][], server = true) => sdk.listen.mock.lastCall?.[2](snap(rows, server));
beforeEach(() => {
  vi.clearAllMocks();
  sdk.probe.mockResolvedValue({});
  sdk.listen.mockImplementation(() => () => {});
});

it('loads legacy history once, then resumes by server receipt time including ties and late offline ratings', async () => {
  const repo = new Repository('review-history-resume');
  await repo.claimSyncOwner(owner);
  await repo.importWords([word]);
  const older = event('legacy');
  const first = event('first');
  const t1 = new Timestamp(1750000000, 123456000);
  const t2 = new Timestamp(1750000008, 654321000);
  sdk.baseline.mockResolvedValue(snap([[older], [first, t1]]));
  const receive = vi.fn(), fail = vi.fn();
  const stop = watchCloudReviewHistory(db, ref, owner, repo, undefined, receive, fail);
  await vi.waitFor(() => expect(sdk.listen).toHaveBeenCalledTimes(1));
  expect(receive).toHaveBeenLastCalledWith([older, first], true, true);
  expect(sdk.after).toHaveBeenLastCalledWith(t1);
  const same = event('same-time');
  const late = event('late-offline', 1, 'word_future');
  send([[first, t1], [same, t1], [late, t2]], false);
  expect(receive).toHaveBeenCalledTimes(1);
  send([[first, t1], [same, t1], [late, t2]]);
  await vi.waitFor(() => expect(receive).toHaveBeenLastCalledWith([older, first, same, late], true, true));
  expect((await repo.readCloudReviewHistory(owner, undefined))?.cursor?.received)
    .toEqual({ seconds: t2.seconds, nanoseconds: t2.nanoseconds });
  await repo.mergeReviewEvents([older, first, same, late], [word], owner);
  expect((await repo.snapshot()).reviews).toHaveLength(3);
  stop();
  const reopened = vi.fn();
  const stopReopened = watchCloudReviewHistory(db, ref, owner, repo, undefined, reopened, fail);
  await vi.waitFor(() => expect(sdk.listen).toHaveBeenCalledTimes(2));
  expect(sdk.baseline).toHaveBeenCalledTimes(1);
  expect(sdk.after).toHaveBeenLastCalledWith(t2);
  send([[late, t2]]);
  await vi.waitFor(() => expect(reopened).toHaveBeenCalled());
  expect(reopened.mock.lastCall?.[0]).toEqual(expect.arrayContaining([older, first, same, late]));
  expect(fail).not.toHaveBeenCalled();
  stopReopened();
});

it('keeps the old watch until rules are published and rejects callbacks from before a local restore', async () => {
  const repo = new Repository('review-history-restore');
  await repo.claimSyncOwner(owner);
  sdk.probe.mockRejectedValueOnce({ code: 'permission-denied' }).mockRejectedValueOnce({ code: 'permission-denied' });
  const receive = vi.fn();
  const stop = watchCloudReviewHistory(db, ref, owner, repo, undefined, receive, vi.fn());
  await vi.waitFor(() => expect(sdk.listen).toHaveBeenCalledTimes(1));
  const rating = event('existing');
  send([[rating]]);
  expect(receive).toHaveBeenLastCalledWith([rating], false, false);
  expect(sdk.baseline).not.toHaveBeenCalled();
  stop();
  await repo.saveCloudReviewHistory(owner, undefined, [{ event: rating }]);
  const backup = await repo.backup();
  await repo.restore(backup);
  const epoch = (await repo.snapshot()).review_cloud_epoch!;
  expect(epoch).toBeTruthy();
  expect(await repo.saveCloudReviewHistory(owner, undefined, [{ event: rating }])).toBe(false);
  expect(await repo.readCloudReviewHistory('other', epoch)).toBeNull();
  expect(await repo.readCloudReviewHistory(owner, epoch)).toEqual({ cursor: undefined, events: [] });
});

it('advances a long-lived listener without counting its repeated boundary as new history', async () => {
  const repo = new Repository('review-history-window');
  await repo.claimSyncOwner(owner);
  const start = new Timestamp(1750000000, 0);
  const end = new Timestamp(1750000001, 0);
  const earlier = event('existing');
  await repo.saveCloudReviewHistory(owner, undefined, [{ event: earlier, received: start }]);
  const receive = vi.fn();
  const stop = watchCloudReviewHistory(db, ref, owner, repo, undefined, receive, vi.fn());
  await vi.waitFor(() => expect(sdk.listen).toHaveBeenCalledTimes(1));
  const updates = Array.from({ length: 250 }, (_, index): [ReviewEvent, Timestamp] => [event(`bulk-${index}`), end]);
  send([[earlier, start], ...updates]);
  await vi.waitFor(() => expect(sdk.listen).toHaveBeenCalledTimes(2));
  expect(sdk.after).toHaveBeenLastCalledWith(end);
  send(updates);
  await vi.waitFor(() => expect(receive).toHaveBeenCalledTimes(1));
  expect(receive.mock.lastCall?.[0]).toHaveLength(251);
  expect(sdk.listen).toHaveBeenCalledTimes(2);
  stop();
});

it('upgrades a receipt already cached by a pre-timing client, without reloading the full collection',async()=>{
  const repo=new Repository('review-history-clock');
  await repo.claimSyncOwner(owner);
  const initial=event(manualId(),Date.now());
  const stamp=Timestamp.now();
  await repo.saveCloudReviewHistory(owner,undefined,[{event:initial,received:stamp}]);
  const receive=vi.fn(),fail=vi.fn();
  const stop=watchCloudReviewHistory(db,ref,owner,repo,undefined,receive,fail);
  await vi.waitFor(()=>expect(sdk.listen).toHaveBeenCalledTimes(1));
  expect(sdk.probe).toHaveBeenCalledTimes(1);
  expect(sdk.after).toHaveBeenCalledWith(Timestamp.fromMillis(new Date().setHours(0,0,0,0)));
  const timed={...initial,card_timing:{recall_ms:100,study_ms:900}};
  send([[timed,stamp]]);
  await vi.waitFor(()=>expect(receive).toHaveBeenCalledWith([timed],true,true));
  expect((await repo.readCloudReviewHistory(owner,undefined))?.events).toEqual([timed]);
  stop();
  const stopAgain=watchCloudReviewHistory(db,ref,owner,repo,undefined,receive,fail);
  await vi.waitFor(()=>expect(sdk.listen).toHaveBeenCalledTimes(2));
  expect(sdk.after).toHaveBeenLastCalledWith(stamp);
  expect(sdk.baseline).not.toHaveBeenCalled();
  expect(fail).not.toHaveBeenCalled();
  stopAgain();
});

it('keeps incremental sync when timing is not yet supported',async()=>{
  const repo=new Repository('review-history-no-clock');
  await repo.claimSyncOwner(owner);
  await repo.saveCloudReviewHistory(owner,undefined,[]);
  sdk.probe.mockRejectedValueOnce({code:'permission-denied'});
  const receive=vi.fn();
  const stop=watchCloudReviewHistory(db,ref,owner,repo,undefined,receive,vi.fn());
  await vi.waitFor(()=>expect(sdk.listen).toHaveBeenCalledTimes(1));
  send([]);
  await vi.waitFor(()=>expect(receive).toHaveBeenCalledWith([],true,false));
  expect(sdk.baseline).not.toHaveBeenCalled();
  stop();
});
