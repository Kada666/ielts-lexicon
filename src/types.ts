import type { CardRound } from './review/cardRound';

export type Level = 'unknown' | 'uncertain';
export type Status = 'needs_review' | 'reviewed';
export type MnemonicType = 'etymology' | 'morphology' | 'phonetic' | 'onomatopoeia' | 'association' | 'word_family';
export interface MnemonicSegment { part: string; meaning: string; cue?: string }
export interface MnemonicRelation { term: string; meaning: string }
export interface Mnemonic {
  id: string; type: MnemonicType; title: string; content: string; source: 'user' | 'codex';
  status: Status; preferred: boolean; segments?: MnemonicSegment[]; reference?: string; revision?: number;
  cue?: string; related?: MnemonicRelation[];
}
export interface Word {
  id: string; word: string; list_ids: number[]; initial_level: Level;
  origins: { list: number | null; symbol: '○' | '△' | '练'; source: string; raw: string; kind?: 'book' | 'listening' | 'reading' | 'writing' | 'speaking' | 'other' }[];
  meaning: string[]; phonetic: string; part_of_speech: string[]; example: string; example_zh: string;
  collocations: string[]; mnemonics: Mnemonic[]; content_status: Status; transcription_status: Status; notes: string;
}
export interface VocabularyFile { format: 'ielts-lexicon-vocabulary'; schema_version: 1; words: Word[] }
export interface Progress {
  word_id: string; state: 'new' | 'learning' | 'review' | 'mastered'; due: number; interval: number;
  streak: number; lapses: number; reviews: number; last_review: number | null;
  algorithm: 'simple-v1' | 'recall-v2'; stability_days?: number; recovery_days?: number;
  retry_step?: 2 | 3 | 4;
}
export type Grade = 'again' | 'hard' | 'good';
export interface TimedAttempt { version: 'timed-v1'; result: 'correct' | 'incorrect' | 'timeout'; elapsed_ms: number }
export interface ReviewEvent { id: string; word_id: string; at: number; grade: Grade; attempt?: TimedAttempt; initial_level?: Level; card_timing?: CardTiming }
export interface CardTiming { recall_ms: number; study_ms: number }
export interface Review extends ReviewEvent {
  before: Progress; after: Progress;
  card_rule?: 1 | 2;
}
export interface MnemonicEdit { at: number; id: string }
export interface Override { word_id: string; meaning: string[]; example: string; example_zh: string; collocations: string[]; mnemonics: Mnemonic[]; updated_at: number; mnemonic_edit?: MnemonicEdit; mnemonics_only?: boolean }
export interface Settings { phonetic: boolean; mnemonics: boolean; example: boolean; daily_limit: number; daily_minutes?: number; text_size?: 'standard' | 'large' | 'extra-large' }
export interface Snapshot { words: Word[]; progress: Progress[]; reviews: Review[]; overrides: Override[]; settings: Settings; card_round?: CardRound; review_cloud_epoch?: string }
export interface Backup extends Omit<Snapshot, 'card_round' | 'review_cloud_epoch'> { format: 'ielts-lexicon-backup'; schema_version: 2; exported_at: string }
export const DAILY_MINUTES = [15,20,30,45,60,90];
export const defaults: Settings = { phonetic: true, mnemonics: true, example: true, daily_limit: 20 };
export function initialMark(word: Word) {
  if (word.initial_level === 'unknown') return '○';
  return word.origins.some(origin => origin.symbol === '△') ? '△' : '练';
}
export const initialLabels = { '○': '陌生', '△': '模糊', '练': '练习' };
export const mnemonicLabels: Record<MnemonicType, string> = { etymology: '真实词源', morphology: '构词拆解', phonetic: '谐音联想', onomatopoeia: '拟声记忆', association: '自由联想', word_family: '词族联想' };
