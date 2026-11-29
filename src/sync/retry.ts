export const QUOTA_COOLDOWN_MS = 15 * 60_000;

export function firestoreCode(error: unknown) {
  return error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
    ? error.code.replace(/^firestore\//, '') : '';
}

export function cardUploadDelay(code: string, failures: number) {
  if (code === 'resource-exhausted') return QUOTA_COOLDOWN_MS;
  if (['aborted', 'unavailable', 'deadline-exceeded', 'cancelled'].includes(code)) {
    return [4_000, 15_000, 60_000][failures - 1] ?? null;
  }
  return null;
}
