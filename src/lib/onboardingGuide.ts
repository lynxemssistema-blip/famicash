export type GuideStepId =
  | 'budget'
  | 'account'
  | 'transaction'
  | 'schedule'
  | 'goal'
  | 'group_pix'
  | 'group_invite'
  | 'group_expense'
  | 'group_split';

export type GuideTargetHint =
  | 'planning_budget'
  | 'planning_accounts'
  | 'quick_add'
  | 'planning_schedules'
  | 'planning_goals'
  | 'family_profile'
  | 'family_group'
  | 'family_split';

export interface GuideStep {
  id: GuideStepId;
  order: number;
  title: string;
  description: string;
  actionLabel: string;
  completed: boolean;
  targetHint: GuideTargetHint;
}

export interface OnboardingGuideState {
  isGroup: boolean;
  steps: GuideStep[];
  completedCount: number;
  totalCount: number;
  progressPercent: number;
  allCompleted: boolean;
  activeStep: GuideStep | null;
}

const GUIDE_MODE_STORAGE_PREFIX = 'famicash_guide_mode_v1';

export function readGuideModePreference(userId: string | null): boolean | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const key = userId
      ? `${GUIDE_MODE_STORAGE_PREFIX}:${userId}`
      : `${GUIDE_MODE_STORAGE_PREFIX}:last`;
    const val = window.localStorage.getItem(key);
    if (val === '1') return true;
    if (val === '0') return false;
    return null;
  } catch {
    return null;
  }
}

export function writeGuideModePreference(userId: string | null, enabled: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const serialized = enabled ? '1' : '0';
  try {
    window.localStorage.setItem(`${GUIDE_MODE_STORAGE_PREFIX}:last`, serialized);
    if (userId) {
      window.localStorage.setItem(`${GUIDE_MODE_STORAGE_PREFIX}:${userId}`, serialized);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function computeOnboardingGuide(params: {
  isSharedGroup: boolean;
  monthlyBudgetLimit: number;
  categoryBudgetsCount: number;
  bankAccountsCount: number;
  transactionsCount: number;
  scheduledItemsCount: number;
  goalsCount: number;
  hasPixKey: boolean;
  membersCount: number;
  hasSplitActivity: boolean;
}): OnboardingGuideState {
  const {
    isSharedGroup,
    monthlyBudgetLimit,
    categoryBudgetsCount,
    bankAccountsCount,
    transactionsCount,
    scheduledItemsCount,
    goalsCount,
    hasPixKey,
    membersCount,
    hasSplitActivity,
  } = params;

  const rawSteps: Array<Omit<GuideStep, 'order'>> = isSharedGroup
    ? [
        {
          id: 'group_pix',
          title: 'Cadastrar sua Chave Pix',
          description: 'Permite gerar Pix Copia e Cola e QR Code nos acertos do grupo.',
          actionLabel: 'Definir Pix',
          completed: hasPixKey,
          targetHint: 'family_profile',
        },
        {
          id: 'group_invite',
          title: 'Convidar membros para o grupo',
          description: 'Compartilhe o código ou link para a turma lançar e dividir junta.',
          actionLabel: 'Ver Convite',
          completed: membersCount > 1,
          targetHint: 'family_group',
        },
        {
          id: 'group_expense',
          title: 'Lançar a 1ª despesa do grupo',
          description: 'Toque no + central e ative o rateio entre os participantes.',
          actionLabel: 'Lançar no +',
          completed: transactionsCount > 0,
          targetHint: 'quick_add',
        },
        {
          id: 'group_split',
          title: 'Conferir Rateio & Link Público',
          description: 'Veja quem paga para quem e compartilhe o resumo ao vivo.',
          actionLabel: 'Abrir Rateio',
          completed: hasSplitActivity,
          targetHint: 'family_split',
        },
      ]
    : [
        {
          id: 'budget',
          title: 'Definir Orçamento & 50-30-20',
          description: 'Configure um teto mensal para ativar o Semáforo e limites por categoria.',
          actionLabel: 'Definir Orçamento',
          completed: monthlyBudgetLimit > 0 || categoryBudgetsCount > 0,
          targetHint: 'planning_budget',
        },
        {
          id: 'account',
          title: 'Cadastrar 1ª Conta ou Cartão',
          description: 'Ative saldo inicial, fechamento da fatura e melhor dia de compra.',
          actionLabel: 'Cadastrar Conta',
          completed: bankAccountsCount > 0,
          targetHint: 'planning_accounts',
        },
        {
          id: 'transaction',
          title: 'Fazer o 1º Lançamento (+)',
          description: 'Registre um gasto ou receita manual, por foto/PDF Pix ou WhatsApp.',
          actionLabel: 'Lançar agora',
          completed: transactionsCount > 0,
          targetHint: 'quick_add',
        },
        {
          id: 'schedule',
          title: 'Cadastrar 1 Conta Fixa ou Parcela',
          description: 'Alimenta sua Previsão de Saldo para os próximos 30, 60 e 90 dias.',
          actionLabel: 'Adicionar Fixa',
          completed: scheduledItemsCount > 0,
          targetHint: 'planning_schedules',
        },
        {
          id: 'goal',
          title: 'Criar 1ª Meta Financeira',
          description: 'Defina um objetivo da família e acompanhe o avanço todo mês.',
          actionLabel: 'Criar Meta',
          completed: goalsCount > 0,
          targetHint: 'planning_goals',
        },
      ];

  const steps: GuideStep[] = rawSteps.map((s, idx) => ({
    ...s,
    order: idx + 1,
  }));

  const completedCount = steps.filter((s) => s.completed).length;
  const totalCount = steps.length;
  const progressPercent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 100;
  const activeStep = steps.find((s) => !s.completed) ?? null;

  return {
    isGroup: isSharedGroup,
    steps,
    completedCount,
    totalCount,
    progressPercent,
    allCompleted: activeStep === null,
    activeStep,
  };
}
