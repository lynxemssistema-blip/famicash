import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  EyeOff,
  Pencil,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { calculateMonthlySummary } from '../lib/finance';
import { formatCurrency, parseCurrencyInput } from '../lib/format';

export function FinancialThermometer() {
  const {
    workspace,
    isSharedGroup,
    profile,
    transactions,
    user,
    canViewGroupBalance,
    isGroupAdmin,
    updateGroupBudget,
    updateProfile,
    showToast,
  } = useApp();

  const [expanded, setExpanded] = useState(false);
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetInput, setBudgetInput] = useState('');
  const [savingBudget, setSavingBudget] = useState(false);

  const isGroup = isSharedGroup;
  const isSpaceGroupRecord = workspace.type === 'group';
  const currentLimit = isSpaceGroupRecord
    ? workspace.group.monthly_budget_limit
    : profile?.monthly_budget_limit ?? 0;

  const canEditBudget = !isGroup || isGroupAdmin;

  const summary = calculateMonthlySummary(transactions, currentLimit);

  // If member has can_view_group_balance === false in a group, show restricted privacy card
  if (isGroup && workspace.type === 'group' && !canViewGroupBalance) {
    const ownTx = transactions.filter((t) => t.user_id === user?.id);
    const ownSummary = calculateMonthlySummary(ownTx, 0);

    return (
      <section
        className={`rounded-3xl bg-gradient-to-br from-slate-900 to-slate-800 text-white shadow-lg transition-all ${
          expanded ? 'p-5 space-y-4' : 'p-4'
        }`}
      >
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="w-full flex items-center justify-between gap-3 text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-white/10 flex items-center justify-center shrink-0">
              <EyeOff className="w-4 h-4 text-amber-300" />
            </span>
            <p className="text-sm font-bold truncate">Saldo consolidado oculto</p>
          </div>

          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 text-[11px] font-semibold text-slate-200 shrink-0">
            <span>{expanded ? 'Recolher' : 'Expandir'}</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </span>
        </button>

        {expanded && (
          <>
            <p className="text-xs text-slate-300 leading-relaxed">
              O administrador de <strong>{workspace.group.name}</strong> restringiu a visualização do saldo total do grupo. Você continua vendo seus próprios lançamentos e as metas familiares.
            </p>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div className="bg-white/10 rounded-2xl p-3">
                <p className="text-[11px] text-slate-300">Suas receitas no grupo</p>
                <p className="text-base font-bold tabular-nums text-emerald-300 mt-0.5">
                  {formatCurrency(ownSummary.totalIncome)}
                </p>
              </div>
              <div className="bg-white/10 rounded-2xl p-3">
                <p className="text-[11px] text-slate-300">Suas despesas no grupo</p>
                <p className="text-base font-bold tabular-nums text-rose-300 mt-0.5">
                  {formatCurrency(ownSummary.totalExpense)}
                </p>
              </div>
            </div>
          </>
        )}
      </section>
    );
  }

  const badgeConfig =
    summary.trafficLight === 'healthy'
      ? {
          bg: 'bg-emerald-500/20 border-emerald-400/30 text-emerald-200',
          bar: 'bg-emerald-400',
          icon: CheckCircle2,
        }
      : summary.trafficLight === 'warning'
      ? {
          bg: 'bg-amber-500/20 border-amber-400/40 text-amber-200',
          bar: 'bg-amber-400',
          icon: AlertTriangle,
        }
      : {
          bg: 'bg-rose-500/25 border-rose-400/40 text-rose-200',
          bar: 'bg-rose-400',
          icon: ShieldAlert,
        };

  const BadgeIcon = badgeConfig.icon;

  async function handleSaveBudget() {
    const parsed = parseCurrencyInput(budgetInput);
    setSavingBudget(true);
    try {
      if (workspace.type === 'group') {
        await updateGroupBudget(workspace.group.id, parsed);
      } else {
        await updateProfile({ monthly_budget_limit: parsed });
      }
      setEditingBudget(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar orçamento.', 'error');
    } finally {
      setSavingBudget(false);
    }
  }

  return (
    <section
      className={`rounded-3xl bg-gradient-to-br from-emerald-950 via-emerald-900 to-slate-900 text-white shadow-xl transition-all ${
        expanded ? 'p-5 space-y-4' : 'p-4'
      }`}
    >
      {/* Top Row: Collapsible Balance & Semáforo */}
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full flex items-center justify-between gap-3 text-left"
      >
        <div className="min-w-0">
          <p className="text-xs font-medium text-emerald-200/80">
            {isGroup
              ? 'Saldo Disponível da Família'
              : workspace.type === 'group'
              ? `Saldo Disponível — ${workspace.group.name}`
              : 'Saldo Disponível (Individual)'}
          </p>
          <p
            className={`font-extrabold tracking-tight tabular-nums font-display transition-all ${
              expanded ? 'text-3xl mt-1' : 'text-xl mt-0.5'
            } ${summary.balance < 0 ? 'text-rose-300' : 'text-white'}`}
          >
            {formatCurrency(summary.balance)}
          </p>
        </div>

        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-bold ${badgeConfig.bg}`}
          >
            <BadgeIcon className="w-3.5 h-3.5" />
            <span>{summary.trafficLightLabel}</span>
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-semibold text-emerald-100">
            <span>{expanded ? 'Recolher' : 'Expandir'}</span>
            {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </span>
        </div>
      </button>

      {expanded && (
        <>
          {/* Income vs Expense */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="bg-white/10 backdrop-blur-xs rounded-2xl p-3 flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-emerald-400/20 text-emerald-300 flex items-center justify-center shrink-0">
                <ArrowUpRight className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] text-emerald-100/75">Receitas</p>
                <p className="text-sm font-bold tabular-nums truncate">
                  {formatCurrency(summary.totalIncome)}
                </p>
              </div>
            </div>

            <div className="bg-white/10 backdrop-blur-xs rounded-2xl p-3 flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-rose-400/20 text-rose-300 flex items-center justify-center shrink-0">
                <ArrowDownRight className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] text-emerald-100/75">Despesas</p>
                <p className="text-sm font-bold tabular-nums truncate">
                  {formatCurrency(summary.totalExpense)}
                </p>
              </div>
            </div>
          </div>

          {/* Termômetro Progress Bar */}
          <div className="bg-black/20 rounded-2xl p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-emerald-100/90 font-medium">
                Termômetro da Realidade ({summary.usagePercent.toFixed(0)}%)
              </span>
              {canEditBudget && !editingBudget && (
                <button
                  type="button"
                  onClick={() => {
                    setBudgetInput(currentLimit > 0 ? String(currentLimit).replace('.', ',') : '');
                    setEditingBudget(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 hover:text-white"
                >
                  <Pencil className="w-3 h-3" />
                  <span>{currentLimit > 0 ? 'Ajustar teto' : 'Definir teto'}</span>
                </button>
              )}
            </div>

            {editingBudget ? (
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  inputMode="decimal"
                  value={budgetInput}
                  onChange={(e) => setBudgetInput(e.target.value)}
                  placeholder="Ex.: 6500,00"
                  className="flex-1 px-3 py-1.5 rounded-xl bg-white/15 border border-white/25 text-white text-xs placeholder:text-white/50 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                />
                <button
                  type="button"
                  onClick={handleSaveBudget}
                  disabled={savingBudget}
                  aria-label="Salvar teto mensal"
                  className="p-2 rounded-xl bg-emerald-500 text-white hover:bg-emerald-400"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditingBudget(false)}
                  aria-label="Cancelar"
                  className="p-2 rounded-xl bg-white/10 text-white hover:bg-white/20"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <>
                <div className="w-full h-2.5 bg-white/15 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${badgeConfig.bar}`}
                    style={{ width: `${summary.clampedPercent}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-emerald-100/75">
                  <span>
                    {summary.referenceType === 'budget'
                      ? `Gasto ${formatCurrency(summary.totalExpense)} de ${formatCurrency(summary.referenceBase)}`
                      : summary.referenceType === 'income'
                      ? `Comprometido ${summary.usagePercent.toFixed(0)}% das receitas`
                      : 'Sem receitas ou teto definido neste mês'}
                  </span>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
