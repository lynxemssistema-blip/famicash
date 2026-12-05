import type {
  EvolutionOverviewResponse,
  EvolutionWorkerCampaignDelta,
  EvolutionWorkerDispatchDelta,
  EvolutionWorkerStepResult,
  WaDispatchRow,
} from '../services/evolutionService';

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
  nowMs = Date.now(),
  options?: { dailyLimitReached?: boolean; outsideBusinessHours?: boolean }
): number {
  if (!nextScheduledFor || options?.dailyLimitReached || options?.outsideBusinessHours) {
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

const ADVANCED_FUNNEL_STAGES = new Set<WaDispatchRow['funnel_stage']>([
  'clicked',
  'free',
  'paid',
]);

export function applyWorkerDeltasToOverview(
  prev: EvolutionOverviewResponse,
  result: EvolutionWorkerStepResult
): EvolutionOverviewResponse {
  const dispatchDeltas = result.updatedDispatches ?? [];
  const campaignDeltas = result.updatedCampaigns ?? [];
  if (dispatchDeltas.length === 0 && campaignDeltas.length === 0) {
    return prev;
  }

  const dispatchById = new Map<string, EvolutionWorkerDispatchDelta>();
  const sentByContactId = new Map<string, EvolutionWorkerDispatchDelta>();
  const sentByPhone = new Map<string, EvolutionWorkerDispatchDelta>();

  for (const delta of dispatchDeltas) {
    dispatchById.set(delta.id, delta);
    if (delta.status === 'sent') {
      if (delta.contact_id) {
        sentByContactId.set(delta.contact_id, delta);
      }
      if (delta.phone) {
        sentByPhone.set(delta.phone, delta);
      }
    }
  }

  const campaignById = new Map<string, EvolutionWorkerCampaignDelta>();
  for (const campDelta of campaignDeltas) {
    campaignById.set(campDelta.id, campDelta);
  }

  let changedDispatches = false;
  const dispatches =
    dispatchById.size === 0
      ? prev.dispatches
      : prev.dispatches.map((d) => {
          const delta = dispatchById.get(d.id);
          if (!delta) return d;
          changedDispatches = true;
          const nextFunnelStage: WaDispatchRow['funnel_stage'] =
            ADVANCED_FUNNEL_STAGES.has(d.funnel_stage)
              ? d.funnel_stage
              : delta.status;
          return {
            ...d,
            status: delta.status,
            scheduled_for: delta.scheduled_for ?? d.scheduled_for,
            sent_at: delta.sent_at ?? d.sent_at,
            error_message: delta.error_message,
            funnel_stage: nextFunnelStage,
          };
        });

  let changedContacts = false;
  const contacts =
    sentByContactId.size === 0 && sentByPhone.size === 0
      ? prev.contacts
      : prev.contacts.map((c) => {
          const sentDelta =
            sentByContactId.get(c.id) ?? sentByPhone.get(c.phone);
          if (!sentDelta) return c;
          changedContacts = true;
          return {
            ...c,
            last_sent_at: sentDelta.sent_at ?? c.last_sent_at,
            last_sent_month: sentDelta.sent_month || c.last_sent_month,
            blocked_current_month:
              sentDelta.sent_month === prev.currentMonth ||
              c.blocked_current_month,
          };
        });

  let changedCampaigns = false;
  const campaigns =
    campaignById.size === 0
      ? prev.campaigns
      : prev.campaigns.map((camp) => {
          const delta = campaignById.get(camp.id);
          if (!delta) return camp;
          changedCampaigns = true;
          return {
            ...camp,
            status: delta.status,
            sent_count: delta.sent_count,
            failed_count: delta.failed_count,
          };
        });

  if (!changedDispatches && !changedContacts && !changedCampaigns) {
    return prev;
  }

  return {
    ...prev,
    dispatches,
    contacts,
    campaigns,
  };
}
