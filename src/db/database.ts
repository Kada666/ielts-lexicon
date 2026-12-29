import { openDB, type DBSchema } from 'idb';
import { defaults, type Backup, type CardTiming, type Grade, type Override, type Progress, type Review, type ReviewEvent, type Settings, type Snapshot, type TimedAttempt, type Word } from '../types';
import { ALGORITHM, freshProgress, manualId, manualRule, replayReviews, schedule, upgradeProgress } from '../review/scheduler';
import { compareCardRounds, parseCardRound, scoreCardRound, type CardRound } from '../review/cardRound';
import { mergeNotebookOverride, mergeWords, notebookChanges, parseBackup, parseSyncEvent, validateWords } from '../utils/validation';
import { correctContinuationOrigins } from '../utils/originCorrections';
import { importRefId, parseImportRef, type ImportRef } from '../sync/imports';
import { compareMnemonicEdits, decodeMnemonicRecord, encodeMnemonics, localMnemonicRecord, type MnemonicRecord } from '../sync/mnemonics';
import { addsTiming, laterReceipt, REVIEW_HISTORY_CURSOR, REVIEW_HISTORY_EPOCH, REVIEW_HISTORY_PREFIX, type CloudReviewRow, type ReviewHistoryCursor } from '../sync/reviewHistory';
import edition from '../../edition.json';
export const DATABASE_NAME = edition.database_name;
interface Schema extends DBSchema {
  words: { key: string; value: Word }; progress: { key: string; value: Progress };
  reviews: { key: string; value: Review }; overrides: { key: string; value: Override };
  meta: { key: string; value: Settings | string | CardRound | ReviewEvent | ReviewHistoryCursor };
}
const reviewCloudKeys = () => IDBKeyRange.bound(REVIEW_HISTORY_PREFIX, REVIEW_HISTORY_PREFIX + '\uffff');
export function connect(name = DATABASE_NAME) {
  // Version 3 prevents older open clients from writing the previous scheduling rules.
  return openDB<Schema>(name, 3, { upgrade(db, old) {
    if (old < 1) { db.createObjectStore('words', {keyPath:'id'}); db.createObjectStore('progress',{keyPath:'word_id'}); db.createObjectStore('reviews',{keyPath:'id'}); db.createObjectStore('meta'); }
    if (old < 2) db.createObjectStore('overrides',{keyPath:'word_id'});
  }, blocked() { if (typeof window !== 'undefined') window.dispatchEvent(new Event('lexicon-db-blocked')); }, blocking(_a,_b,event) { (event.target as IDBDatabase).close(); } });
}

// A stale offline client might have replayed a new manual event using legacy rules.
function needsReplay(review: Review) {
  const rule = manualRule(review);
  return !!rule && review.card_rule !== rule;
}

function legacySchedules(words: Word[], progress: Progress[], reviews: Review[]) {
  const legacy = new Map(progress.filter(p => p.algorithm !== ALGORITHM).map(p => [p.word_id, p]));
  const stale = new Set(reviews.filter(needsReplay).map(r => r.word_id));
  for (const p of progress) if (stale.has(p.word_id)) legacy.set(p.word_id, p);
  const history = new Map<string, Review[]>();
  for (const review of reviews) {
    if (!legacy.has(review.word_id)) continue;
    const entries = history.get(review.word_id) ?? [];
    entries.push(review);
    history.set(review.word_id, entries);
  }
  return words.flatMap(word => {
    const previous = legacy.get(word.id);
    if (!previous) return [];
    const events = history.get(word.id);
    return [events?.length ? replayReviews(word, events) : { progress: upgradeProgress(previous), reviews: [] }];
  });
}

export class Repository {
  constructor(public name = DATABASE_NAME) {}
  async snapshot(): Promise<Snapshot> {
    const db = await connect(this.name); const tx = db.transaction(['words','progress','reviews','overrides','meta'], 'readonly');
    const [words,progress,reviews,overrides,settings,storedRound,reviewCloudEpoch] = await Promise.all([tx.objectStore('words').getAll(),tx.objectStore('progress').getAll(),tx.objectStore('reviews').getAll(),tx.objectStore('overrides').getAll(),tx.objectStore('meta').get('settings'),tx.objectStore('meta').get('card-round'),tx.objectStore('meta').get(REVIEW_HISTORY_EPOCH)]);
    await tx.done;
    const misclassified = words.filter(word => correctContinuationOrigins(word) !== word);
    if (misclassified.length) {
      try {
        const update = db.transaction('words', 'readwrite');
        for (const { id } of misclassified) {
          const current = await update.store.get(id);
          if (!current) continue;
          const corrected = correctContinuationOrigins(current);
          if (corrected !== current) await update.store.put(corrected);
        }
        await update.done;
      } finally { db.close(); }
      return this.snapshot();
    }
    if (progress.some(p => p.algorithm !== ALGORITHM) || reviews.some(needsReplay)) {
      try {
        const migration = db.transaction(['words','progress','reviews'], 'readwrite');
        const wordStore = migration.objectStore('words');
        const progressStore = migration.objectStore('progress');
        const reviewStore = migration.objectStore('reviews');
        const current = await Promise.all([wordStore.getAll(), progressStore.getAll(), reviewStore.getAll()] as const);
        for (const change of legacySchedules(...current)) {
          await progressStore.put(change.progress);
          for (const review of change.reviews) await reviewStore.put(review);
        }
        await migration.done;
      } finally { db.close(); }
      return this.snapshot();
    }
    db.close();
    return { words, progress, reviews, overrides, settings: { ...defaults, ...(typeof settings === 'object' ? settings : {}) },
      card_round: parseCardRound(storedRound) ?? undefined, review_cloud_epoch: typeof reviewCloudEpoch === 'string' ? reviewCloudEpoch : undefined };
  }
  async importWords(words: Word[]) {
    validateWords(words); const db = await connect(this.name); const tx = db.transaction(['words','progress','overrides'], 'readwrite');
    const previous = await tx.objectStore('words').getAll();
    const previousById = new Map(previous.map(word => [word.id, word]));
    const merged = mergeWords(previous,words);
    for (const incoming of words) {
      const old = previousById.get(incoming.id);
      if (!old) continue;
      const changes = notebookChanges(old, incoming);
      if (!changes.length) continue;
      const overrides = tx.objectStore('overrides');
      const override = await overrides.get(incoming.id);
      if (override) await overrides.put(mergeNotebookOverride(override, old, changes));
    }
    for (const w of merged) { await tx.objectStore('words').put(w); if (!await tx.objectStore('progress').get(w.id)) await tx.objectStore('progress').put(freshProgress(w)); }
    await tx.done; db.close();
  }
  async applyNotebookRevisions(revisions: Word[]) {
    const db = await connect(this.name);
    try {
      const tx = db.transaction(['words', 'overrides'], 'readwrite');
      for (const revised of revisions) {
        const old = await tx.objectStore('words').get(revised.id);
        if (!old) continue;
        const changes = notebookChanges(old, revised);
        if (!changes.length) continue;
        const [word] = mergeWords([old], [{...old, mnemonics: changes}]);
        await tx.objectStore('words').put(word);
        const override = await tx.objectStore('overrides').get(old.id);
        if (override) await tx.objectStore('overrides').put(mergeNotebookOverride(override, old, changes));
      }
      await tx.done;
    } finally {
      db.close();
    }
  }
  async grade(wordId: string, grade: Grade, now = Date.now(), attempt?: TimedAttempt, round?: CardRound, timing?: CardTiming) {
    const db = await connect(this.name);
    try {
      const tx = db.transaction(['words','progress','reviews','meta'], 'readwrite');
      const word = await tx.objectStore('words').get(wordId);
      if (!word) { await tx.done; throw new Error('单词不存在，请刷新后重试'); }
      const progressStore = tx.objectStore('progress');
      const reviewStore = tx.objectStore('reviews');
      const before = await progressStore.get(wordId) ?? freshProgress(word);
      const manual = !attempt;
      const event = { id: manual ? manualId() : crypto.randomUUID(),
        ...(manual ? { card_rule: 2 as const, ...(timing ? { card_timing: timing } : {}) } : {}),
        word_id: wordId, at: now, grade, initial_level: word.initial_level, ...(attempt ? { attempt } : {}) };
      if (round) {
        const meta = tx.objectStore('meta');
        const stored = parseCardRound(await meta.get('card-round'));
        if (!stored || stored.change_id !== round.change_id || stored.status !== 'active'
          || stored.word_ids[stored.cursor] !== wordId || Object.hasOwn(stored.scores, wordId)) {
          await tx.done;
          throw new Error('本轮进度已更新，请在当前卡片重新作答。');
        }
        await meta.put(scoreCardRound(stored, wordId, event.id), 'card-round');
      }
      if (before.last_review !== null && (before.last_review >= now || before.algorithm !== ALGORITHM)) {
        const history = (await reviewStore.getAll()).filter(review => review.word_id === wordId);
        const replayed = replayReviews(word, [...history, event]);
        if (history.length) {
          for (const review of replayed.reviews) await reviewStore.put(review);
          await progressStore.put(replayed.progress);
          await tx.done;
          return;
        }
      }
      const after = schedule(word, before, grade, now, attempt, manual);
      await reviewStore.put({ ...event, before, after });
      await progressStore.put(after);
      await tx.done;
    } finally { db.close(); }
  }
  async saveCardRound(round: CardRound, expected?: CardRound) {
    const db = await connect(this.name);
    try {
      if (!parseCardRound(round)) throw new Error('本轮复习进度无效。');
      const tx = db.transaction('meta', 'readwrite');
      const local = parseCardRound(await tx.store.get('card-round'));
      const matches = local?.change_id === expected?.change_id;
      if (matches) await tx.store.put(round, 'card-round');
      await tx.done;
      if (!matches) throw new Error('本轮进度已更新，请重试。');
    } finally { db.close(); }
  }
  async receiveCardRound(owner: string, round: CardRound) {
    const db = await connect(this.name);
    try {
      const tx = db.transaction(['meta', 'reviews', 'words'], 'readwrite');
      const meta = tx.objectStore('meta');
      const local = parseCardRound(await meta.get('card-round'));
      if (await meta.get('sync-owner') !== owner || (local && compareCardRounds(round, local) <= 0)) {
        await tx.done;
        return false;
      }
      if (round.status === 'active') {
        const ratings = await Promise.all(Object.entries(round.scores).map(async ([id, event]) =>
          (await tx.objectStore('reviews').get(event))?.word_id === id));
        const words = await Promise.all(round.word_ids.map(id => tx.objectStore('words').getKey(id)));
        if (ratings.includes(false) || words.includes(undefined)) {
          await tx.done;
          return false;
        }
      }
      await meta.put(round, 'card-round');
      await tx.done;
      return true;
    } finally { db.close(); }
  }
  async claimSyncOwner(owner: string) {
    const db=await connect(this.name);
    try {
      const tx=db.transaction('meta','readwrite');
      const current=await tx.store.get('sync-owner');
      if(!current)await tx.store.put(owner,'sync-owner');
      await tx.done;
      return !current||current===owner;
    } finally {db.close();}
  }
  async syncOwner() {
    const db=await connect(this.name);
    try {return await db.get('meta','sync-owner');}
    finally {db.close();}
  }
  async mergeImportedWords(owner:string, refs:ImportRef[], bundled:ReadonlyMap<string,Word>) {
    const db=await connect(this.name);
    try {
      const tx=db.transaction(['meta','words','progress'],'readwrite');
      const words=tx.objectStore('words'),progress=tx.objectStore('progress');
      if(await tx.objectStore('meta').get('sync-owner')!==owner){await tx.done;return false;}
      let changed=false;
      for(const value of refs) {
        const ref=parseImportRef(value);
        if(!ref)continue;
        const incoming=bundled.get(importRefId(ref));
        if(!incoming)continue;
        const local=await words.get(incoming.id);
        if(local?.list_ids.includes(ref.list))continue;
        const word:Word=local?{
          ...local,list_ids:[...local.list_ids,ref.list].sort((left,right)=>left-right),
          origins:[...local.origins,...incoming.origins],
          initial_level:local.initial_level==='unknown'||incoming.initial_level==='unknown'?'unknown':'uncertain',
        }:incoming;
        await words.put(word);
        if(!await progress.get(word.id))await progress.put(freshProgress(word));
        changed=true;
      }
      await tx.done;
      return changed;
    } finally {db.close();}
  }
  async readCloudReviewHistory(owner: string, epoch: string | undefined) {
    const db = await connect(this.name);
    try {
      const tx = db.transaction('meta', 'readonly');
      if (await tx.store.get('sync-owner') !== owner || await tx.store.get(REVIEW_HISTORY_EPOCH) !== epoch) {
        await tx.done;
        return null;
      }
      const cursor = await tx.store.get(REVIEW_HISTORY_CURSOR) as ReviewHistoryCursor | undefined;
      const values = await tx.store.getAll(reviewCloudKeys());
      await tx.done;
      const events = values.flatMap(value => {
        const event = parseSyncEvent(value);
        return event ? [event] : [];
      });
      return { cursor, events };
    } finally { db.close(); }
  }
  async saveCloudReviewHistory(owner: string, epoch: string | undefined, rows: CloudReviewRow[], timingChecked = false) {
    const db = await connect(this.name);
    try {
      const tx = db.transaction('meta', 'readwrite');
      if (await tx.store.get('sync-owner') !== owner || await tx.store.get(REVIEW_HISTORY_EPOCH) !== epoch) {
        await tx.done;
        return false;
      }
      const previous = await tx.store.get(REVIEW_HISTORY_CURSOR) as ReviewHistoryCursor | undefined;
      let received = previous?.received;
      for (const row of rows) {
        await tx.store.put(row.event, REVIEW_HISTORY_PREFIX + row.event.id);
        received = laterReceipt(received, row.received);
      }
      // A missing cursor record means bootstrapping is required. An empty object represents a completed legacy-only bootstrap.
      await tx.store.put({ ...(received ? { received } : {}),
        ...(timingChecked || previous?.timingChecked ? {timingChecked:true} : {}) }, REVIEW_HISTORY_CURSOR);
      await tx.done;
      return true;
    } finally { db.close(); }
  }
  async mergeReviewEvents(events: ReviewEvent[], bundled: Word[], owner?: string, epoch?: string | null) {
    const db=await connect(this.name);
    try {
      const tx=db.transaction(['words','reviews','progress','meta'],'readwrite');
      if(owner!==undefined&&await tx.objectStore('meta').get('sync-owner')!==owner){await tx.done;return false;}
      if(epoch!==undefined&&await tx.objectStore('meta').get(REVIEW_HISTORY_EPOCH)!==(epoch??undefined)){await tx.done;return false;}
      const wordStore=tx.objectStore('words'),reviewStore=tx.objectStore('reviews');
      const [localWords,localReviews]=await Promise.all([wordStore.getAll(),reviewStore.getAll()]);
      const words=new Map(localWords.map(word=>[word.id,word]));
      const known=new Map<string,ReviewEvent>(localReviews.map(review=>[review.id,review]));
      let enriched=false;
      const available=new Map(bundled.map(word=>[word.id,word]));
      const additions=new Map<string,ReviewEvent[]>();
      for(const value of events){
        const event=parseSyncEvent(value);
        if(!event)continue;
        const previous=known.get(event.id);
        if(previous){
          if(addsTiming(previous,event)){
            previous.card_timing=event.card_timing;
            // A new event in this batch is written below, along with its schedule.
            if('before' in previous)await reviewStore.put(previous as Review);
            enriched=true;
          }
          continue;
        }
        const word=words.get(event.word_id)??available.get(event.word_id);
        if(!word)continue;
        if(!words.has(word.id)){
          words.set(word.id,word);
          await wordStore.put({...word,transcription_status:'reviewed'});
        }
        known.set(event.id,event);
        const list=additions.get(word.id)??[];
        list.push(event);
        additions.set(word.id,list);
      }
      if(additions.size){
        for(const review of localReviews)additions.get(review.word_id)?.push(review);
        for(const [wordId,history] of additions){
          const word=words.get(wordId)!;
          const { progress, reviews } = replayReviews(word, history);
          for (const review of reviews) await reviewStore.put(review);
          await tx.objectStore('progress').put(progress);
        }
      }
      await tx.done;
      return enriched||additions.size>0;
    } finally {db.close();}
  }
  async saveOverride(value: Override, options?:{mnemonicsOnly?:boolean;originalMnemonics?:Word['mnemonics']}) {
    const db=await connect(this.name);
    try {
      const tx=db.transaction(['words','overrides'],'readwrite');
      const word=await tx.objectStore('words').get(value.word_id);
      if(!word){await tx.done;throw new Error('单词不存在，请刷新后重试');}
      const store=tx.objectStore('overrides'),previous=await store.get(word.id);
      const old=previous&&localMnemonicRecord(word,previous);
      const incoming=encodeMnemonics(word.id,value.mnemonics,{at:0,id:'legacy'});
      const base=encodeMnemonics(word.id,word.mnemonics,{at:0,id:'legacy'});
      const original=options?.originalMnemonics;
      const edited=!original||incoming.payload!==encodeMnemonics(word.id,original,{at:0,id:'legacy'}).payload;
      const changed=edited&&incoming.payload!==(old?.payload??base.payload);
      const mnemonic_edit=changed?{at:Math.max(value.updated_at,(old?.at??0)+1),id:crypto.randomUUID()}:
        previous?.mnemonic_edit??(old?{at:old.at,id:old.edit_id}:undefined);
      const mnemonics_only=!!options?.mnemonicsOnly&&(!previous||previous.mnemonics_only===true);
      const content=options?.mnemonicsOnly?(mnemonics_only?word:previous!):value;
      await store.put({...value,meaning:content.meaning,example:content.example,example_zh:content.example_zh,
        collocations:content.collocations,mnemonics:edited?value.mnemonics:(previous??word).mnemonics,
        mnemonics_only,
        ...(mnemonic_edit?{mnemonic_edit}:{})});
      await tx.done;
    } finally {db.close();}
  }
  async mnemonicSyncEnabled(owner:string) {
    const db=await connect(this.name);
    try {return await db.get('meta','mnemonic-sync-owner')===owner;}
    finally {db.close();}
  }
  async setMnemonicSync(owner:string,enabled:boolean) {
    const db=await connect(this.name);
    try {
      const tx=db.transaction('meta','readwrite');
      if(await tx.store.get('sync-owner')===owner){
        if(enabled)await tx.store.put(owner,'mnemonic-sync-owner');
        else await tx.store.delete('mnemonic-sync-owner');
      }
      await tx.done;
    } finally {db.close();}
  }
  async mergeMnemonicRecords(owner:string,records:MnemonicRecord[]) {
    const db=await connect(this.name);
    try {
      const tx=db.transaction(['words','overrides','meta'],'readwrite');
      const meta=tx.objectStore('meta');
      if(await meta.get('sync-owner')!==owner||await meta.get('mnemonic-sync-owner')!==owner){await tx.done;return false;}
      const store=tx.objectStore('overrides');
      let changed=false;
      for(const incoming of records){
        const parsed=decodeMnemonicRecord(incoming,incoming.word_id);
        if(!parsed)continue;
        const word=await tx.objectStore('words').get(incoming.word_id);
        if(!word)continue;
        const previous=await store.get(word.id);
        const local=previous&&localMnemonicRecord(word,previous);
        if(local&&compareMnemonicEdits(incoming,local)<=0)continue;
        const mnemonics_only=!previous||previous.mnemonics_only===true;
        const content=mnemonics_only?word:previous!;
        await store.put({word_id:word.id,meaning:content.meaning,example:content.example,example_zh:content.example_zh,
          collocations:content.collocations,mnemonics:parsed.mnemonics,updated_at:previous?.updated_at??incoming.at,
          mnemonic_edit:{at:incoming.at,id:incoming.edit_id},mnemonics_only});
        changed=true;
      }
      await tx.done;
      return changed;
    } finally {db.close();}
  }
  async saveSettings(value: Settings) { const db = await connect(this.name); await db.put('meta',value,'settings'); db.close(); }
  async backup(): Promise<Backup> {
    const { words, progress, reviews, overrides, settings } = await this.snapshot();
    return {format:'ielts-lexicon-backup',schema_version:2,exported_at:new Date().toISOString(),words,progress,reviews,overrides,settings};
  }
  async restore(input: unknown) {
    const backup = parseBackup(input); // 任何验证失败均发生在事务之前。
    const db = await connect(this.name); const tx = db.transaction(['words','progress','reviews','overrides','meta'],'readwrite');
    for (const store of ['words','progress','reviews','overrides'] as const) await tx.objectStore(store).clear();
    for (const w of backup.words) await tx.objectStore('words').put(correctContinuationOrigins(w));
    for (const p of backup.progress) await tx.objectStore('progress').put(p);
    for (const r of backup.reviews) await tx.objectStore('reviews').put(r);
    for (const o of backup.overrides) await tx.objectStore('overrides').put(o);
    await tx.objectStore('meta').delete('card-round');
    await tx.objectStore('meta').delete(reviewCloudKeys());
    await tx.objectStore('meta').delete(REVIEW_HISTORY_CURSOR);
    await tx.objectStore('meta').put(crypto.randomUUID(),REVIEW_HISTORY_EPOCH);
    await tx.objectStore('meta').put(backup.settings,'settings'); await tx.done; db.close();
  }
}
export function effectiveWords(s: Snapshot) { return s.words.map(w => { const o = s.overrides.find(x=>x.word_id===w.id); return !o?w:o.mnemonics_only?{...w,mnemonics:o.mnemonics}:{...w,meaning:o.meaning,example:o.example,example_zh:o.example_zh,collocations:o.collocations,mnemonics:o.mnemonics}; }); }
