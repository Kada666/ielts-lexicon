import { doc, getDocFromServer, getDocsFromServer, onSnapshot, orderBy, query, startAt, Timestamp, waitForPendingWrites,
  type CollectionReference, type Firestore, type QuerySnapshot } from 'firebase/firestore';
import type { Repository } from '../db/database';
import type { ReviewEvent } from '../types';
import { parseSyncEvent } from '../utils/validation';
import { firestoreCode } from './retry';
import { dayKey, isManual } from '../review/scheduler';
import { addsTiming, laterReceipt, type CloudReviewRow, type ReviewReceiptTime } from './reviewHistory';

const REVIEW_WINDOW = 250;

export async function supportsReviewHistoryCursor(db: Firestore, uid: string, feature = 'review_history') {
  try {
    // The rule grants owner-only get access. The probe document itself can remain absent.
    await getDocFromServer(doc(db, 'users', uid, 'sync_meta', feature));
    return true;
  } catch (cause) {
    if (firestoreCode(cause) === 'permission-denied') return false;
    throw cause;
  }
}

function readRows(snapshot: QuerySnapshot): CloudReviewRow[] {
  return snapshot.docs.flatMap(row => {
    if (row.metadata.hasPendingWrites) return [];
    const data = row.data();
    const event = parseSyncEvent(data);
    if (!event || event.id !== row.id) return [];
    const stamp = data.received_at;
    return [{ event, ...(stamp instanceof Timestamp ? { received: { seconds: stamp.seconds, nanoseconds: stamp.nanoseconds } } : {}) }];
  });
}

export function watchCloudReviewHistory(
  db: Firestore, ref: CollectionReference, uid: string, repo: Repository, epoch: string | undefined,
  update: (events: ReviewEvent[], incremental: boolean, timing: boolean) => void, fail: (error: unknown) => void,
) {
  let active = true;
  let stop: (() => void) | undefined;
  let revision = 0;
  let queue = Promise.resolve();
  const events = new Map<string, ReviewEvent>();
  let latest: ReviewReceiptTime | undefined;
  let delivered = false;
  let timing = false;
  let checkTiming = false;

  function error(cause: unknown) {
    if (!active) return;
    active = false;
    stop?.();
    fail(cause);
  }

  async function remember(rows: CloudReviewRow[], bootstrap = false) {
    let boundary = latest;
    const additions = rows.filter(({event}) => {
      const prior = events.get(event.id);
      return !prior || addsTiming(prior,event);
    });
    for (const row of rows) boundary = laterReceipt(boundary, row.received);
    const advanced = latest !== boundary;
    if (bootstrap || additions.length || advanced || checkTiming) {
      // Save the advancing boundary together with all new events, including unknown words.
      const lastRow = advanced ? rows.find(row => row.received === boundary) : undefined;
      const fresh = lastRow && !additions.includes(lastRow) ? [...additions, lastRow] : additions;
      if (!await repo.saveCloudReviewHistory(uid, epoch, fresh, timing)) return false;
      checkTiming = false;
      for (const { event } of additions) events.set(event.id, event);
      latest = boundary;
    }
    if (active && (!delivered || additions.length || bootstrap)) {
      delivered = true;
      update([...events.values()], true, timing);
    }
    return active;
  }

  function listen(since: ReviewReceiptTime | undefined) {
    stop?.();
    const version = ++revision;
    const ordered = query(ref, orderBy('received_at'));
    // Revisit the last timestamp group. Multiple records can share a server timestamp.
    const scope = since ? query(ordered, startAt(new Timestamp(since.seconds, since.nanoseconds))) : ordered;
    stop = onSnapshot(scope, { includeMetadataChanges: true }, snapshot => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
      queue = queue.then(async () => {
        if (!active || version !== revision) return;
        if (!await remember(readRows(snapshot))) return;
        if (snapshot.size >= REVIEW_WINDOW && latest && laterReceipt(since, latest) !== since) listen(latest);
      }).catch(error);
    }, error);
  }

  async function start() {
    // One probe on current deployments. Fall back only on older rules.
    timing = await supportsReviewHistoryCursor(db, uid, 'card_timing');
    const incremental = timing || await supportsReviewHistoryCursor(db, uid);
    if (!active) return;
    if (!incremental) {
      stop = onSnapshot(ref, { includeMetadataChanges: true }, snapshot => {
        if (active && !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
          update(readRows(snapshot).map(row => row.event), false, false);
        }
      }, error);
      return;
    }
    const local = await repo.readCloudReviewHistory(uid, epoch);
    if (!active || !local) return;
    for (const event of local.events) events.set(event.id, event);
    latest = local.cursor?.received;
    if (!local.cursor) {
      await waitForPendingWrites(db);
      if (!active) return;
      const snapshot = await getDocsFromServer(ref);
      if (!active || !await remember(readRows(snapshot), true)) return;
    }
    // A previous build may already have advanced its cursor while ignoring timing.
    // Revisit at most today's server receipts once, without resetting the full mirror.
    checkTiming = timing && !!local.cursor && !local.cursor.timingChecked;
    const midnight = new Date().setHours(0,0,0,0);
    const revisit = checkTiming && latest && latest.seconds * 1000 >= midnight
      && local.events.some(e => !e.card_timing && isManual(e) && dayKey(e.at) === dayKey(midnight));
    listen(revisit ? {seconds:midnight/1000,nanoseconds:0} : latest);
  }

  void start().catch(error);
  return () => { active = false; stop?.(); };
}
