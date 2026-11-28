import { useEffect, useMemo, useState } from 'react';
import type { Repository } from '../db/database';
import type { ReviewEvent, Snapshot } from '../types';
import { compareCardRounds, type CardRound } from '../review/cardRound';
import type { createCloud } from './firebase';

export interface CardRoundSyncState {
  status: string;
  blocking?: boolean;
  retry?: () => void;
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
  const [server, setServer] = useState<{ uid: string; retry: number; round: CardRound | null }>();
  const [failure, setFailure] = useState<{ uid: string; retry: number; text: string }>();
  const [waitingExpired, setWaitingExpired] = useState(false);
  const remote = uid && server?.uid === uid && server.retry === retry ? server : undefined;
  const error = uid && failure?.uid === uid && failure.retry === retry ? failure.text : '';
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
    const unsubscribe = cloud.watchCardRound(uid, round => {
      if (active) setServer({ uid, retry, round });
    }, cause => {
      if (active) setFailure({ uid, retry, text: 'code' in cause && cause.code === 'permission-denied'
        ? '续接权限尚未开通，进度已保存到本机。'
        : '无法读取云端续接进度，进度已保存到本机。' });
    });
    return () => { active = false; unsubscribe(); };
  }, [cloud, uid, retry]);

  useEffect(() => {
    setWaitingExpired(false);
    if (!uid || !online || remote || error) return;
    const timer = setTimeout(() => setWaitingExpired(true), 5000);
    return () => clearTimeout(timer);
  }, [uid, online, remote, error, retry]);

  useEffect(() => {
    if (!uid || !incoming || error) return;
    let active = true;
    void repo.receiveCardRound(uid, incoming).then(changed => {
      if (changed) return refresh();
    }).catch(() => {
      if (active) setFailure({ uid, retry, text: '无法合并续接进度，请重试。' });
    });
    return () => { active = false; };
  }, [uid, incoming, error, repo, refresh, retry, snapshot.reviews, snapshot.words]);

  useEffect(() => {
    if (!online || !uid || !cloud || !local || !remote || incoming || !ratingsAcknowledged
      || error || tooLong || remote.round?.change_id === local.change_id) return;
    let active = true;
    void cloud.uploadCardRound(uid, local).catch(() => {
      if (active) setFailure({ uid, retry, text: '本轮已存到本机，云端续接同步失败，请重试。' });
    });
    return () => { active = false; };
  }, [online, uid, cloud, local, remote, incoming, ratingsAcknowledged, error, retry, tooLong]);

  let status = '';
  if (uid) {
    if (!online) status = '本轮进度已存到本机，联网后同步';
    else if (error) status = error;
    else if (missingWords) status = '正在等候本轮词汇同步。自建词需要先在本机导入。';
    else if (incoming) status = '正在接收本轮进度…';
    else if (!remote) status = waitingExpired ? '云端尚未响应，可以先在本机复习' : '正在查询云端续接进度…';
    else if (tooLong) status = '本轮包含超长词条，仅支持在本机继续';
    else if (local && remote?.round?.change_id === local.change_id) status = local.status === 'active'
      ? '本轮已同步，可换设备继续' : '本轮进度已同步';
    else if (local) status = '已存到本机，正在同步本轮进度…';
  } else if (local?.status === 'active') status = '本轮已存到本机';
  return { status, error, blocking: !!uid && online && !error && ((!remote && !waitingExpired) || !!incoming) };
}
