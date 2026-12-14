import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Pencil,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { calculateMonthlySummary } from '../lib/finance';
import { formatDisplayCurrency, parseCurrencyInput } from '../lib/format';

export function FinancialThermometer() {
  const {
    workspace,
    isSharedGroup,
    profile,
    transactions,
    previousBalance,
    user,
    canViewGroupBalance,
    isGroupAdmin,
    hideValues,
    toggleHideValues,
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

  const summary = calculateMonthlySummary(transactions, currentLimit, previousBalance);

  // If member has can_view_group_balance === false in a group, show restricted privacy card
  if (isGroup && workspace.type === 'group' && !canViewGroupBalance) {
    const ownTx = transactions.filter((t) => t.user_id === user?.id);
    const ownSummary = calculateMonthlySummary(ownTx, 0);

    return (
      <section
        className={`rounded-2xl bg-gradient-to-br from-slate-900 to-slate-800 text-white shadow-md transition-all ${
          expanded ? 'p-3.5 space-y-2.5' : 'p-3'
        }`}
      >
        <div className="w-full flex items-center justify-between gap-2">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="flex items-center gap-2 min-w-0 flex-1 text-left"
          >
            <span className="w-7 h-7 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
              <EyeOff className="w-3.5 h-3.5 text-amber-300" />
            </span>
            <p className="text-xs font-bold truncate">Saldo consolidado oculto</p>
          </button>

          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-semibold text-slate-200 shrink-0"
          >
            <span>{expanded ? 'Recolher' : 'Expandir'}</span>
            {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>

        {expanded && (
          <>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              O administrador de <strong>{workspace.group.name}</strong> restringiu a visualização do saldo total do grupo. Você continua vendo seus próprios lançamentos e as metas familiares.
            </p>

            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <div className="bg-white/10 rounded-xl p-2.5">
                <p className="text-[10px] text-slate-300">Suas receitas no grupo</p>
                <p className="text-sm font-bold tabular-nums text-emerald-300 mt-0.5">
                  {formatDisplayCurrency(ownSummary.totalIncome, hideValues)}
                </p>
              </div>
              <div className="bg-white/10 rounded-xl p-2.5">
                <p className="text-[10px] text-slate-300">Suas despesas no grupo</p>
                <p className="text-sm font-bold tabular-nums text-rose-300 mt-0.5">
                  {formatDisplayCurrency(ownSummary.totalExpense, hideValues)}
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
      className={`rounded-2xl bg-gradient-to-br from-emerald-950 via-emerald-900 to-slate-900 text-white shadow-lg transition-all ${
        expanded ? 'p-3.5 space-y-2.5' : 'p-3'
      }`}
    >
      {/* Top Row: Collapsible Balance & Privacy Eye + Semáforo */}
      <div className="w-full flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((prev) => !prev)}
              className="text-[11px] font-medium text-emerald-200/85 truncate text-left"
            >
              {isGroup
                ? 'Saldo Disponível da Família'
                : workspace.type === 'group'
                ? `Saldo Disponível — ${workspace.group.name}`
                : 'Saldo Disponível (Individual)'}
            </button>
            <button
              type="button"
              onClick={toggleHideValues}
              title={hideValues ? 'Mostrar saldos e valores' : 'Ocultar saldos e valores'}
              aria-label={hideValues ? 'Mostrar saldos e valores' : 'Ocultar saldos e valores'}
              className="p-1 rounded-lg bg-white/10 hover:bg-white/20 text-emerald-100 shrink-0 transition-colors"
            >
              {hideValues ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>

          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="text-left block w-full"
          >
            <p
              className={`font-extrabold tracking-tight tabular-nums font-display transition-all ${
                expanded ? 'text-2xl mt-0.5' : 'text-lg mt-0.5'
              } ${summary.balance < 0 && !hideValues ? 'text-rose-300' : 'text-white'}`}
            >
              {formatDisplayCurrency(summary.balance, hideValues)}
            </p>
            {summary.previousBalance !== 0 && (
              <p className="text-[10px] text-emerald-100/85 tabular-nums truncate mt-0.5">
                Saldo anterior:{' '}
                <span
                  className={
                    hideValues
                      ? 'font-bold text-white'
                      : summary.previousBalance < 0
                      ? 'font-bold text-rose-300'
                      : 'font-bold text-emerald-300'
                  }
                >
                  {summary.previousBalance > 0 && !hideValues ? '+' : ''}
                  {formatDisplayCurrency(summary.previousBalance, hideValues)}
                </span>{' '}
                • Mês:{' '}
                <span
                  className={
                    hideValues
                      ? 'font-bold text-white'
                      : summary.monthlyBalance < 0
                      ? 'font-bold text-rose-300'
                      : 'font-bold text-emerald-300'
                  }
                >
                  {summary.monthlyBalance > 0 && !hideValues ? '+' : ''}
                  {formatDisplayCurrency(summary.monthlyBalance, hideValues)}
                </span>
              </p>
            )}
          </button>
        </div>

        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="flex flex-col items-end gap-1 shrink-0 text-right"
        >
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${badgeConfig.bg}`}
          >
            <BadgeIcon className="w-3 h-3" />
            <span>{summary.trafficLightLabel}</span>
          </span>
          <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-white/10 text-[9.5px] font-semibold text-emerald-100">
            <span>{expanded ? 'Recolher' : 'Detalhes'}</span>
            {expanded ? <ChevronUp className="w-2.5 h-2.5" /> : <ChevronDown className="w-2.5 h-2.5" />}
          </span>
        </button>
      </div>

      {expanded && (
        <>
          {/* Income vs Expense */}
          <div className="grid grid-cols-2 gap-2">
            <div className="bg-white/10 backdrop-blur-xs rounded-xl p-2 flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-emerald-400/20 text-emerald-300 flex items-center justify-center shrink-0">
                <ArrowUpRight className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] text-emerald-100/75">Entradas do mês</p>
                <p className="text-xs font-bold tabular-nums truncate">
                  {formatDisplayCurrency(summary.totalIncome, hideValues)}
                </p>
              </div>
            </div>

            <div className="bg-white/10 backdrop-blur-xs rounded-xl p-2 flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-rose-400/20 text-rose-300 flex items-center justify-center shrink-0">
                <ArrowDownRight className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] text-emerald-100/75">Saídas do mês</p>
                <p className="text-xs font-bold tabular-nums truncate">
                  {formatDisplayCurrency(summary.totalExpense, hideValues)}
                </p>
              </div>
            </div>
          </div>

          {/* Carryover Strip: Saldo anterior + Resultado do mês -> Próx. mês */}
          <div className="grid grid-cols-3 gap-1.5">
            <div className="bg-white/10 rounded-xl px-2 py-1.5 min-w-0">
              <p className="text-[9.5px] text-emerald-100/75 truncate">Saldo anterior</p>
              <p
                className={`text-[11px] font-bold tabular-nums truncate ${
                  hideValues
                    ? 'text-white'
                    : summary.previousBalance < 0
                    ? 'text-rose-300'
                    : 'text-emerald-300'
                }`}
              >
                {formatDisplayCurrency(summary.previousBalance, hideValues)}
              </p>
            </div>
            <div className="bg-white/10 rounded-xl px-2 py-1.5 min-w-0">
              <p className="text-[9.5px] text-emerald-100/75 truncate">Resultado do mês</p>
              <p
                className={`text-[11px] font-bold tabular-nums truncate ${
                  hideValues
                    ? 'text-white'
                    : summary.monthlyBalance < 0
                    ? 'text-rose-300'
                    : 'text-emerald-300'
                }`}
              >
                {formatDisplayCurrency(summary.monthlyBalance, hideValues)}
              </p>
            </div>
            <div className="bg-white/10 rounded-xl px-2 py-1.5 min-w-0">
              <p className="text-[9.5px] text-emerald-100/75 truncate">Próx. mês</p>
              <p
                className={`text-[11px] font-bold tabular-nums truncate ${
                  hideValues
                    ? 'text-white'
                    : summary.balance < 0
                    ? 'text-rose-300'
                    : 'text-emerald-300'
                }`}
              >
                {formatDisplayCurrency(summary.balance, hideValues)}
              </p>
            </div>
          </div>

          {/* Termômetro Progress Bar */}
          <div className="bg-black/20 rounded-xl p-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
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
                  className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-300 hover:text-white"
                >
                  <Pencil className="w-3 h-3" />
                  <span>{currentLimit > 0 ? 'Ajustar teto' : 'Definir teto'}</span>
                </button>
              )}
            </div>

            {editingBudget ? (
              <div className="flex items-center gap-2 pt-0.5">
                <input
                  type="text"
                  inputMode="decimal"
                  value={budgetInput}
                  onChange={(e) => setBudgetInput(e.target.value)}
                  placeholder="Ex.: 6500,00"
                  className="flex-1 px-2.5 py-1 rounded-lg bg-white/15 border border-white/25 text-white text-xs placeholder:text-white/50 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                />
                <button
                  type="button"
                  onClick={handleSaveBudget}
                  disabled={savingBudget}
                  aria-label="Salvar teto mensal"
                  className="p-1.5 rounded-lg bg-emerald-500 text-white hover:bg-emerald-400"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditingBudget(false)}
                  aria-label="Cancelar"
                  className="p-1.5 rounded-lg bg-white/10 text-white hover:bg-white/20"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <>
                <div className="w-full h-2 bg-white/15 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${badgeConfig.bar}`}
                    style={{ width: `${summary.clampedPercent}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] text-emerald-100/75">
                  <span>
                    {summary.referenceType === 'budget'
                      ? `Gasto ${formatDisplayCurrency(summary.totalExpense, hideValues)} de ${formatDisplayCurrency(summary.referenceBase, hideValues)}`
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
