import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeOnboardingGuide,
  readGuideModePreference,
  writeGuideModePreference,
} from '../lib/onboardingGuide';

describe('Onboarding Step-by-Step Guide Engine', () => {
  beforeEach(() => {
    const map = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
          setItem: (k: string, v: string) => {
            map.set(k, String(v));
          },
          removeItem: (k: string) => {
            map.delete(k);
          },
          clear: () => {
            map.clear();
          },
        },
      },
      configurable: true,
      writable: true,
    });
  });

  it('guides personal workspace through the 5 steps in strict sequence', () => {
    const step1 = computeOnboardingGuide({
      isSharedGroup: false,
      monthlyBudgetLimit: 0,
      categoryBudgetsCount: 0,
      bankAccountsCount: 0,
      transactionsCount: 0,
      scheduledItemsCount: 0,
      goalsCount: 0,
      hasPixKey: false,
      membersCount: 1,
      hasSplitActivity: false,
    });
    expect(step1.completedCount).toBe(0);
    expect(step1.totalCount).toBe(5);
    expect(step1.activeStep?.id).toBe('budget');
    expect(step1.allCompleted).toBe(false);

    const step2 = computeOnboardingGuide({
      isSharedGroup: false,
      monthlyBudgetLimit: 3000,
      categoryBudgetsCount: 0,
      bankAccountsCount: 0,
      transactionsCount: 0,
      scheduledItemsCount: 0,
      goalsCount: 0,
      hasPixKey: false,
      membersCount: 1,
      hasSplitActivity: false,
    });
    expect(step2.completedCount).toBe(1);
    expect(step2.activeStep?.id).toBe('account');

    const step3 = computeOnboardingGuide({
      isSharedGroup: false,
      monthlyBudgetLimit: 0,
      categoryBudgetsCount: 1,
      bankAccountsCount: 1,
      transactionsCount: 0,
      scheduledItemsCount: 0,
      goalsCount: 0,
      hasPixKey: false,
      membersCount: 1,
      hasSplitActivity: false,
    });
    expect(step3.completedCount).toBe(2);
    expect(step3.activeStep?.id).toBe('transaction');
    expect(step3.activeStep?.targetHint).toBe('quick_add');

    const done = computeOnboardingGuide({
      isSharedGroup: false,
      monthlyBudgetLimit: 4000,
      categoryBudgetsCount: 2,
      bankAccountsCount: 1,
      transactionsCount: 5,
      scheduledItemsCount: 2,
      goalsCount: 1,
      hasPixKey: true,
      membersCount: 1,
      hasSplitActivity: false,
    });
    expect(done.completedCount).toBe(5);
    expect(done.progressPercent).toBe(100);
    expect(done.allCompleted).toBe(true);
    expect(done.activeStep).toBeNull();
  });

  it('adapts sequence for shared groups (Pix -> Invite -> Expense -> Split)', () => {
    const g1 = computeOnboardingGuide({
      isSharedGroup: true,
      monthlyBudgetLimit: 1000,
      categoryBudgetsCount: 0,
      bankAccountsCount: 0,
      transactionsCount: 0,
      scheduledItemsCount: 0,
      goalsCount: 0,
      hasPixKey: false,
      membersCount: 1,
      hasSplitActivity: false,
    });
    expect(g1.totalCount).toBe(4);
    expect(g1.activeStep?.id).toBe('group_pix');

    const g2 = computeOnboardingGuide({
      isSharedGroup: true,
      monthlyBudgetLimit: 1000,
      categoryBudgetsCount: 0,
      bankAccountsCount: 0,
      transactionsCount: 1,
      scheduledItemsCount: 0,
      goalsCount: 0,
      hasPixKey: true,
      membersCount: 2,
      hasSplitActivity: false,
    });
    expect(g2.completedCount).toBe(3);
    expect(g2.activeStep?.id).toBe('group_split');
  });

  it('persists guide mode toggle preference per user', () => {
    expect(readGuideModePreference('user-1')).toBeNull();
    writeGuideModePreference('user-1', false);
    expect(readGuideModePreference('user-1')).toBe(false);
    writeGuideModePreference('user-1', true);
    expect(readGuideModePreference('user-1')).toBe(true);
  });
});
