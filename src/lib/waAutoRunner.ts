export const WA_AUTO_RUNNER_STORAGE_KEY = 'famicash_wa_auto_runner';
export const WA_WORKER_LEASE_STORAGE_KEY = 'famicash_wa_worker_lease_until';
export const WA_AUTO_RUNNER_CHANGE_EVENT = 'famicash:wa-auto-runner-change';
export const WA_QUEUE_UPDATED_EVENT = 'famicash:wa-queue-updated';
export const WA_WORKER_TICK_EVENT = 'famicash:wa-worker-tick';

function safeGetStorageItem(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorageItem(key: string, value: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

function safeRemoveStorageItem(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch {
    // Ignore storage restrictions
  }
}

export function isWaAutoRunnerEnabled(): boolean {
  return safeGetStorageItem(WA_AUTO_RUNNER_STORAGE_KEY) !== 'off';
}

export function setWaAutoRunnerEnabled(enabled: boolean): void {
  safeSetStorageItem(WA_AUTO_RUNNER_STORAGE_KEY, enabled ? 'on' : 'off');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(WA_AUTO_RUNNER_CHANGE_EVENT, { detail: { enabled } })
    );
  }
}

export function notifyWaQueueUpdated(): void {
  safeRemoveStorageItem(WA_WORKER_LEASE_STORAGE_KEY);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(WA_QUEUE_UPDATED_EVENT));
  }
}

export function tryAcquireWorkerLease(
  nowMs = Date.now(),
  leaseDurationMs = 12_000
): boolean {
  const existingRaw = safeGetStorageItem(WA_WORKER_LEASE_STORAGE_KEY);
  if (existingRaw) {
    const existingUntil = Number(existingRaw);
    if (Number.isFinite(existingUntil) && existingUntil > nowMs) {
      return false;
    }
  }
  safeSetStorageItem(WA_WORKER_LEASE_STORAGE_KEY, String(nowMs + leaseDurationMs));
  return true;
}

export function getNextWorkerPollDelayMs(
  nextScheduledFor: string | null,
  nowMs = Date.now()
): number {
  if (!nextScheduledFor) {
    return 60_000;
  }
  const targetMs = new Date(nextScheduledFor).getTime();
  if (!Number.isFinite(targetMs)) {
    return 15_000;
  }
  const diff = targetMs - nowMs;
  if (diff <= 15_000) {
    return 15_000;
  }
  return Math.min(Math.max(diff, 15_000), 30_000);
}
