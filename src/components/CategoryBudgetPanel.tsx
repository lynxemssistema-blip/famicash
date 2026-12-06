import { useState } from 'react';
import { AlertTriangle, Check, Pencil, PiggyBank, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatDisplayCurrency, parseCurrencyInput } from '../lib/format';
import type { BudgetBucket } from '../types/database';
import { CategoryIcon } from './CategoryIcon';

const BUCKET_META: Record<
  BudgetBucket,
  { label: string; badgeClass: string; barClass: string; targetLabel: string }
> = {
  essential: {
    label: 'Essencial',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    barClass: 'bg-sky-500',
    targetLabel: 'Meta 50%',
  },
  want: {
    label: 'Desejo',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    barClass: 'bg-amber-500',
    targetLabel: 'Meta 30%',
  },
  investment: {
    label: 'Investimento',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    barClass: 'bg-emerald-500',
    targetLabel: 'Meta 20%',
  },
};

export function CategoryBudgetPanel() {
  const {
    workspace,
    categoryBudgetSummary,
    hideValues,
    saveCategoryBudget,
    deleteCategoryBudget,
    showToast,
  } = useApp();

  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [limitRaw, setLimitRaw] = useState('');
  const [bucketChoice, setBucketChoice] = useState<BudgetBucket>('essential');
  const [saving, setSaving] = useState(false);

  const activeGroupId = workspace.type === 'group' ? workspace.group.id : null;

  function openEditor(catId: string, currentLimit: number, currentBucket: BudgetBucket) {
    setEditingCategoryId(catId);
    setLimitRaw(currentLimit > 0 ? currentLimit.toFixed(2).replace('.', ',') : '');
    setBucketChoice(currentBucket);
  }

  async function handleSave(categoryId: string) {
    const parsedLimit = parseCurrencyInput(limitRaw);
    if (!Number.isFinite(parsedLimit) || parsedLimit < 0) {
      showToast('Informe um limite mensal válido (ou 0 para remover teto).', 'error');
      return;
    }

    setSaving(true);
    try {
      await saveCategoryBudget({
        group_id: activeGroupId,
        category_id: categoryId,
        monthly_limit: parsedLimit,
        bucket: bucketChoice,
      });
      setEditingCategoryId(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar orçamento.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(budgetId: string) {
    setSaving(true);
    try {
      await deleteCategoryBudget(budgetId);
      setEditingCategoryId(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao remover limite.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      {/* Regra 50-30-20 Summary */}
      <section className="bg-white rounded-2xl border border-slate-100 p-3 space-y-2.5 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <PiggyBank className="w-4 h-4 text-emerald-600" />
            <div>
              <h3 className="text-xs font-extrabold text-slate-900">Regra 50-30-20 do Mês</h3>
              <p className="text-[10px] text-slate-500">
                Referência:{' '}
                <strong className="text-slate-700 tabular-nums">
                  {formatDisplayCurrency(categoryBudgetSummary.referenceBase, hideValues)}
                </strong>
              </p>
            </div>
          </div>

          {(categoryBudgetSummary.overBudgetCount > 0 ||
            categoryBudgetSummary.warningCount > 0) && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[9.5px] font-bold">
              <AlertTriangle className="w-3 h-3 text-amber-600" />
              <span>
                {categoryBudgetSummary.overBudgetCount > 0
                  ? `${categoryBudgetSummary.overBudgetCount} estourou`
                  : `${categoryBudgetSummary.warningCount} em atenção`}
              </span>
            </span>
          )}
        </div>

        {/* Stacked 50-30-20 Bar */}
        <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden flex">
          {categoryBudgetSummary.rule503020.map((b) => {
            const widthPct =
              categoryBudgetSummary.referenceBase > 0
                ? Math.min(100, (b.spent / categoryBudgetSummary.referenceBase) * 100)
                : 0;
            if (widthPct <= 0) return null;
            return (
              <div
                key={b.bucket}
                className={`${BUCKET_META[b.bucket].barClass} h-full transition-all`}
                style={{ width: `${widthPct}%` }}
                title={`${b.label}: ${b.actualPercent}%`}
              />
            );
          })}
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {categoryBudgetSummary.rule503020.map((b) => {
            const meta = BUCKET_META[b.bucket];
            return (
              <div
                key={b.bucket}
                className="rounded-xl bg-slate-50 border border-slate-100 p-2 space-y-0.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[9.5px] font-bold text-slate-600 truncate">
                    {b.label}
                  </span>
                  <span className="text-[9px] font-semibold text-slate-400">
                    {meta.targetLabel}
                  </span>
                </div>
                <p className="text-xs font-extrabold text-slate-900 tabular-nums">
                  {b.actualPercent.toFixed(0)}%
                </p>
                <p className="text-[9.5px] text-slate-500 tabular-nums truncate">
                  {formatDisplayCurrency(b.spent, hideValues)}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Per-Category Limits */}
      <section className="space-y-2">
        <div>
          <h3 className="text-xs font-extrabold text-slate-900">Limites por Categoria</h3>
          <p className="text-[10.5px] text-slate-500">
            Toque no lápis para definir um teto mensal e ajustar o grupo 50-30-20
          </p>
        </div>

        {categoryBudgetSummary.categories.map((item) => {
          const isEditing = editingCategoryId === item.category.id;
          const meta = BUCKET_META[item.bucket];
          const barWidth = Math.min(100, item.percent);

          return (
            <div
              key={item.category.id}
              className={`bg-white rounded-2xl border p-2.5 space-y-2 shadow-xs ${
                item.status === 'danger'
                  ? 'border-rose-200'
                  : item.status === 'warning'
                  ? 'border-amber-200'
                  : 'border-slate-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 shrink-0">
                    <CategoryIcon name={item.category.icon} className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {item.category.name}
                      </p>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 tabular-nums">
                      Gasto:{' '}
                      <strong className="text-slate-800">
                        {formatDisplayCurrency(item.spent, hideValues)}
                      </strong>
                      {item.monthlyLimit > 0
                        ? ` de ${formatDisplayCurrency(item.monthlyLimit, hideValues)} (${item.percent.toFixed(0)}%)`
                        : ' • Sem teto definido'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  aria-label={`Configurar orçamento de ${item.category.name}`}
                  onClick={() =>
                    isEditing
                      ? setEditingCategoryId(null)
                      : openEditor(item.category.id, item.monthlyLimit, item.bucket)
                  }
                  className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 shrink-0"
                >
                  {isEditing ? <X className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                </button>
              </div>

              {item.monthlyLimit > 0 && (
                <div className="space-y-1">
                  <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        item.status === 'danger'
                          ? 'bg-rose-500'
                          : item.status === 'warning'
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                      }`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                  <p
                    className={`text-[10px] font-semibold tabular-nums ${
                      item.status === 'danger'
                        ? 'text-rose-600'
                        : item.status === 'warning'
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {item.remaining >= 0
                      ? `Disponível: ${formatDisplayCurrency(item.remaining, hideValues)}`
                      : `Excedido em ${formatDisplayCurrency(Math.abs(item.remaining), hideValues)}`}
                  </p>
                </div>
              )}

              {isEditing && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                        Limite mensal (R$)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={limitRaw}
                        onChange={(e) => setLimitRaw(e.target.value)}
                        placeholder="0,00"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                        Grupo 50-30-20
                      </label>
                      <select
                        value={bucketChoice}
                        onChange={(e) => setBucketChoice(e.target.value as BudgetBucket)}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 bg-white"
                      >
                        <option value="essential">Essencial (50%)</option>
                        <option value="want">Desejo (30%)</option>
                        <option value="investment">Investimento (20%)</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    {item.budgetId ? (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleDelete(item.budgetId!)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Limpar</span>
                      </button>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSave(item.category.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-bold"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{saving ? 'Salvando...' : 'Salvar Limite'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}
