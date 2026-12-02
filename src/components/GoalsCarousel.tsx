import { ChevronRight, Plus, Target } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { calculateGoalProgress } from '../lib/finance';
import { formatCurrency, formatDateBR } from '../lib/format';
import type { GoalWithContributions } from '../types/database';

interface GoalsCarouselProps {
  onContribute: (goal: GoalWithContributions) => void;
  onSeeAll: () => void;
}

export function GoalsCarousel({ onContribute, onSeeAll }: GoalsCarouselProps) {
  const { goals } = useApp();

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5">
          <Target className="w-4 h-4 text-emerald-600" />
          <h2 className="text-sm font-bold text-slate-900">Metas e Objetivos</h2>
        </div>
        <button
          type="button"
          onClick={onSeeAll}
          className="inline-flex items-center gap-0.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
        >
          <span>Ver todas</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {goals.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-200 rounded-2xl p-4 text-center space-y-2">
          <p className="text-xs text-slate-500">Nenhuma meta cadastrada neste espaço ainda.</p>
          <button
            type="button"
            onClick={onSeeAll}
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Ir para Metas</span>
          </button>
        </div>
      ) : (
        <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4">
          {goals.map((goal) => {
            const progress = calculateGoalProgress(goal);
            return (
              <div
                key={goal.id}
                className="min-w-[248px] max-w-[248px] bg-white rounded-2xl border border-slate-100 shadow-xs p-4 flex flex-col justify-between gap-3 shrink-0"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 line-clamp-2 leading-snug">
                      {goal.title}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                        progress.isCompleted
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {progress.percent.toFixed(0)}%
                    </span>
                  </div>

                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        progress.isCompleted ? 'bg-emerald-500' : 'bg-sky-500'
                      }`}
                      style={{ width: `${progress.clampedPercent}%` }}
                    />
                  </div>

                  <div className="flex items-baseline justify-between text-xs tabular-nums">
                    <span className="font-bold text-slate-900">
                      {formatCurrency(goal.current_amount)}
                    </span>
                    <span className="text-slate-400">
                      de {formatCurrency(goal.target_amount)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                  <span className="text-[11px] text-slate-400">
                    {goal.deadline ? `Até ${formatDateBR(goal.deadline)}` : 'Sem prazo'}
                  </span>

                  {progress.isCompleted ? (
                    <span className="text-[11px] font-bold text-emerald-600">Concluída!</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onContribute(goal)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors"
                    >
                      Contribuir
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
