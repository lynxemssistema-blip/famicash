import { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, Pencil, Plus, Target, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { calculateGoalProgress } from '../lib/finance';
import { formatDateBR, formatDisplayCurrency } from '../lib/format';
import type { GoalWithContributions } from '../types/database';
import { Avatar } from './Avatar';

interface GoalsViewProps {
  onNewGoal: () => void;
  onEditGoal: (goal: GoalWithContributions) => void;
  onContribute: (goal: GoalWithContributions) => void;
}

export function GoalsView({ onNewGoal, onEditGoal, onContribute }: GoalsViewProps) {
  const { isSharedGroup, goals, isGroupAdmin, hideValues, removeGoal, showToast } = useApp();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const isGroup = isSharedGroup;
  const canManageGoals = !isGroup || isGroupAdmin;

  async function handleDelete(goal: GoalWithContributions) {
    try {
      await removeGoal(goal.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao remover meta.', 'error');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {isGroup ? 'Metas da Família' : 'Minhas Metas Pessoais'}
          </h2>
          <p className="text-xs text-slate-500">
            {isGroup
              ? 'Todos os integrantes podem acompanhar e contribuir juntos.'
              : 'Objetivos financeiros privados da sua conta individual.'}
          </p>
        </div>

        {canManageGoals && (
          <button
            type="button"
            onClick={onNewGoal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Nova Meta</span>
          </button>
        )}
      </div>

      {!canManageGoals && (
        <div className="bg-sky-50 border border-sky-200 text-sky-900 text-xs rounded-2xl px-3.5 py-2.5">
          Apenas o administrador do grupo cria ou edita metas familiares, mas você pode contribuir com qualquer valor nas metas abaixo!
        </div>
      )}

      {goals.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-200 rounded-3xl p-8 text-center space-y-3">
          <span className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 inline-flex items-center justify-center">
            <Target className="w-6 h-6" />
          </span>
          <div>
            <p className="text-sm font-bold text-slate-900">Nenhuma meta criada ainda</p>
            <p className="text-xs text-slate-500 mt-1">
              Defina um objetivo para acompanhar o progresso em tempo real.
            </p>
          </div>
          {canManageGoals && (
            <button
              type="button"
              onClick={onNewGoal}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
            >
              <Plus className="w-4 h-4" />
              <span>Criar primeira meta</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {goals.map((goal) => {
            const progress = calculateGoalProgress(goal);
            const isExpanded = expandedId === goal.id;

            return (
              <div
                key={goal.id}
                className="bg-white rounded-2xl border border-slate-100 shadow-xs p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900 truncate">{goal.title}</h3>
                      {progress.isCompleted && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                          <CheckCircle2 className="w-3 h-3" />
                          Concluída
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {goal.deadline ? `Prazo: ${formatDateBR(goal.deadline)}` : 'Sem prazo definido'}
                    </p>
                  </div>

                  {canManageGoals && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditGoal(goal)}
                        aria-label="Editar meta"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(goal)}
                        aria-label="Excluir meta"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Progress bar */}
                <div className="space-y-1.5">
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        progress.isCompleted ? 'bg-emerald-500' : 'bg-sky-500'
                      }`}
                      style={{ width: `${progress.clampedPercent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span>
                      <strong className="text-slate-900">
                        {formatDisplayCurrency(goal.current_amount, hideValues)}
                      </strong>{' '}
                      <span className="text-slate-400">
                        de {formatDisplayCurrency(goal.target_amount, hideValues)}
                      </span>
                    </span>
                    <span className="font-bold text-slate-700">{progress.percent.toFixed(0)}%</span>
                  </div>
                </div>

                {/* Actions Footer */}
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : goal.id)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800"
                  >
                    <span>
                      {goal.contributions.length}{' '}
                      {goal.contributions.length === 1 ? 'contribuição' : 'contribuições'}
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {!progress.isCompleted && (
                    <button
                      type="button"
                      onClick={() => onContribute(goal)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold transition-colors"
                    >
                      Contribuir
                    </button>
                  )}
                </div>

                {/* Contribution history */}
                {isExpanded && (
                  <div className="bg-slate-50 rounded-xl p-2.5 space-y-1.5">
                    {goal.contributions.length === 0 ? (
                      <p className="text-[11px] text-slate-500 text-center py-1">
                        Nenhuma contribuição registrada ainda.
                      </p>
                    ) : (
                      goal.contributions.map((c) => {
                        const name = c.contributor?.full_name || 'Integrante';
                        return (
                          <div
                            key={c.id}
                            className="flex items-center justify-between text-[11px]"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <Avatar
                                name={name}
                                avatarUrl={c.contributor?.avatar_url}
                                size="xs"
                              />
                              <span className="font-medium text-slate-700 truncate">{name}</span>
                              <span className="text-slate-400">• {formatDateBR(c.created_at)}</span>
                            </div>
                            <span className="font-bold text-emerald-600 tabular-nums shrink-0">
                              {hideValues
                                ? formatDisplayCurrency(c.amount, true)
                                : `+ ${formatDisplayCurrency(c.amount, false)}`}
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
