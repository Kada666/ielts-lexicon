import { useEffect, useMemo, useRef, useState } from 'react';
import type { Repository } from '../db/database';
import type { ReviewEvent, Snapshot } from '../types';
import { compareCardRounds, type CardRound } from '../review/cardRound';
import type { createCloud } from './firebase';
import { cardUploadDelay, firestoreCode } from './retry';

export interface CardRoundSyncState {
  phase: 'local' | 'offline' | 'syncing' | 'synced' | 'error';
  status: string;
  blocking?: boolean;
}

export function useCardRoundSync({ repo, cloud, uid, snapshot, reviewEvents, online, retry, refresh }: {
  repo: Repository;
  cloud: ReturnType<typeof createCloud> | null;
  uid: string | null;
  snapshot: Snapshot;
  reviewEvents: ReviewEvent[] | null;
  online: boolean;
  retry: number;
  refresh: () => Promise<void>;
}) {
  const [server, setServer] = useState<{ uid: string; round: CardRound | null }>();
  const [failure, setFailure] = useState<{ uid: string; text: string }>();
  const [watchVersion, setWatchVersion] = useState(0);
  const listenerFailed = useRef(false);
  const lastRetry = useRef(retry);
  const [uploading, setUploading] = useState<string>();
  const [submitted, setSubmitted] = useState<{ uid: string; changeId: string }>();
  const [writeFailure, setWriteFailure] = useState<{ uid: string; code: string; retryAt: number | null }>();
  const consecutiveFailures = useRef({ uid: '', count: 0 });
  const [waitingExpired, setWaitingExpired] = useState(false);
  const remote = uid && server?.uid === uid ? server : undefined;
  const error = uid && failure?.uid === uid ? failure.text : '';
  const writeProblem = uid && writeFailure?.uid === uid ? writeFailure : undefined;
  const local = snapshot.card_round;
  const locallyAvailable = useMemo(() => new Set(snapshot.words.map(word => word.id)), [snapshot.words]);
  const acknowledged = useMemo(() => new Map(reviewEvents?.map(event => [event.id, event.word_id])), [reviewEvents]);
  const ratingsAcknowledged = local && Object.entries(local.scores).every(([word, id]) => acknowledged.get(id) === word);
  const incoming = remote?.round && (!local || compareCardRounds(remote.round, local) > 0) ? remote.round : undefined;
  const missingWords = incoming?.status === 'active' && incoming.word_ids.some(id => !locallyAvailable.has(id));
  const tooLong = local?.word_ids.some(id => id.length > 180);

  useEffect(() => {
    if (!cloud || !uid) return;
    let active = true;
    listenerFailed.current = false;
    const unsubscribe = cloud.watchCardRound(uid, round => {
      if (active) setServer(previous => previous?.uid === uid && previous.round?.change_id === round?.change_id
        ? previous : { uid, round });
    }, cause => {
      if (!active) return;
      listenerFailed.current = true;
      const code = firestoreCode(cause);
      setFailure({ uid, text: code === 'permission-denied'
        ? '续接权限尚未开通，进度已保存到本机。'
        : code === 'resource-exhausted'
          ? 'Firestore 读取额度已用尽或请求受限，本轮仍保存在本机。'
          : '无法读取云端续接进度，进度已保存到本机。' });
    });
    return () => { active = false; unsubscribe(); };
  }, [cloud, uid, watchVersion]);

  useEffect(() => {
    if (lastRetry.current === retry) return;
    lastRetry.current = retry;
    setFailure(undefined);
    if (listenerFailed.current) {
      setServer(undefined);
      setWatchVersion(value => value + 1);
    }
    if (!writeProblem?.retryAt) {
      consecutiveFailures.current.count = 0;
      setWriteFailure(undefined);
    }
  }, [retry, writeProblem]);

  useEffect(() => {
    if (!writeProblem?.retryAt) return;
    const timeout = setTimeout(() => {
      setWriteFailure(current => current === writeProblem ? undefined : current);
    }, Math.max(0, writeProblem.retryAt - Date.now()));
    return () => clearTimeout(timeout);
  }, [writeProblem]);

  useEffect(() => {
    setWaitingExpired(false);
    if (!uid || !online || remote || error) return;
    const timer = setTimeout(() => setWaitingExpired(true), 5000);
    return () => clearTimeout(timer);
  }, [uid, online, remote, error]);

  useEffect(() => {
    if (!uid || !incoming || error) return;
    let active = true;
    void repo.receiveCardRound(uid, incoming).then(changed => {
      if (changed) return refresh();
    }).catch(() => {
      if (active) setFailure({ uid, text: '无法合并续接进度，请重试。' });
    });
    return () => { active = false; };
  }, [uid, incoming, error, repo, refresh, snapshot.reviews, snapshot.words]);

  useEffect(() => {
    if (!online || !uid || !cloud || !local || !remote || incoming || !ratingsAcknowledged
      || error || tooLong || writeProblem || uploading
      || remote.round?.change_id === local.change_id
      || (submitted?.uid === uid && submitted.changeId === local.change_id)) return;
    // Let several rapid navigation changes collapse into the latest saved position.
    const timer = setTimeout(() => {
      setUploading(uid);
      void cloud.uploadCardRound(uid, local).then(() => {
        consecutiveFailures.current = { uid, count: 0 };
        setSubmitted({ uid, changeId: local.change_id });
      }).catch(cause => {
        const count = consecutiveFailures.current.uid === uid ? consecutiveFailures.current.count + 1 : 1;
        consecutiveFailures.current = { uid, count };
        const code = firestoreCode(cause);
        const delay = cardUploadDelay(code, count);
        setWriteFailure({ uid, code, retryAt: delay === null ? null : Date.now() + delay });
      }).finally(() => setUploading(undefined));
    }, 700);
    return () => clearTimeout(timer);
  }, [online, uid, cloud, local, remote, incoming, ratingsAcknowledged, error, tooLong, writeProblem, uploading, submitted]);

  let indicator: Pick<CardRoundSyncState, 'phase' | 'status'> = { phase: 'local', status: '' };
  if (uid) {
    if (!online) indicator = { phase: 'offline', status: '本轮进度已存到本机，联网后同步' };
    else if (error) indicator = { phase: 'error', status: error };
    else if (writeProblem) {
      const messages: Record<string, string> = {
        'resource-exhausted': 'Firestore 读取额度已用尽或请求受限。本轮已存到本机，稍后自动重试。',
        'permission-denied': '云端拒绝写入续接进度，请检查 Firestore 规则。本轮已存到本机。',
      };
      indicator = { phase: 'error', status: messages[writeProblem.code] ?? (writeProblem.retryAt
        ? '云端暂时无法连接。本轮已存到本机，稍后自动重试。'
        : '本轮已存到本机，云端续接同步失败，请重试。') };
    } else if (missingWords) indicator = { phase: 'syncing', status: '正在等候本轮词汇同步。自建词需要先在本机导入。' };
    else if (incoming) indicator = { phase: 'syncing', status: '正在接收本轮进度…' };
    else if (!remote) indicator = { phase: 'syncing', status: waitingExpired ? '云端尚未响应，可以先在本机复习' : '正在查询云端续接进度…' };
    else if (tooLong) indicator = { phase: 'local', status: '本轮包含超长词条，仅支持在本机继续' };
    else if (!local) indicator = { phase: 'synced', status: '' };
    else if (remote.round?.change_id === local.change_id) indicator = {
      phase: 'synced', status: local.status === 'active' ? '本轮已同步，可换设备继续' : '本轮进度已同步',
    };
    else indicator = { phase: 'syncing', status: '已存到本机，正在同步本轮进度…' };
  } else if (local?.status === 'active') indicator.status = '本轮已存到本机';
  return { ...indicator, error: error || (writeProblem ? indicator.status : ''), canRetry: !writeProblem?.retryAt && !uploading,
    blocking: !!uid && online && !error && ((!remote && !waitingExpired) || !!incoming) };
}
