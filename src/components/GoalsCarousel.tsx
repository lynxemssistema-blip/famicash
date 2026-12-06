import { ChevronRight, Plus, Target } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { calculateGoalProgress } from '../lib/finance';
import { formatDateBR, formatDisplayCurrency } from '../lib/format';
import type { GoalWithContributions } from '../types/database';

interface GoalsCarouselProps {
  onContribute: (goal: GoalWithContributions) => void;
  onSeeAll: () => void;
}

export function GoalsCarousel({ onContribute, onSeeAll }: GoalsCarouselProps) {
  const { goals, hideValues } = useApp();

  return (
    <section className="space-y-1.5">
      <div className="flex items-center justify-between px-0.5">
        <div className="flex items-center gap-1.5">
          <Target className="w-3.5 h-3.5 text-emerald-600" />
          <h2 className="text-xs font-bold text-slate-900">Metas e Objetivos</h2>
        </div>
        <button
          type="button"
          onClick={onSeeAll}
          className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800"
        >
          <span>Ver todas</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {goals.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-200 rounded-xl p-3 text-center space-y-1.5">
          <p className="text-[11px] text-slate-500">Nenhuma meta cadastrada neste espaço ainda.</p>
          <button
            type="button"
            onClick={onSeeAll}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
          >
            <Plus className="w-3 h-3" />
            <span>Ir para Metas</span>
          </button>
        </div>
      ) : (
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5 -mx-3 px-3">
          {goals.map((goal) => {
            const progress = calculateGoalProgress(goal);
            return (
              <div
                key={goal.id}
                className="min-w-[205px] max-w-[205px] bg-white rounded-xl border border-slate-100 shadow-xs p-2.5 flex flex-col justify-between gap-2 shrink-0"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-1.5">
                    <h3 className="text-xs font-bold text-slate-900 line-clamp-1 leading-snug">
                      {goal.title}
                    </h3>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                        progress.isCompleted
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {progress.percent.toFixed(0)}%
                    </span>
                  </div>

                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        progress.isCompleted ? 'bg-emerald-500' : 'bg-sky-500'
                      }`}
                      style={{ width: `${progress.clampedPercent}%` }}
                    />
                  </div>

                  <div className="flex items-baseline justify-between text-[11px] tabular-nums">
                    <span className="font-bold text-slate-900">
                      {formatDisplayCurrency(goal.current_amount, hideValues)}
                    </span>
                    <span className="text-slate-400 text-[10px]">
                      de {formatDisplayCurrency(goal.target_amount, hideValues)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-100">
                  <span className="text-[10px] text-slate-400 truncate">
                    {goal.deadline ? `Até ${formatDateBR(goal.deadline)}` : 'Sem prazo'}
                  </span>

                  {progress.isCompleted ? (
                    <span className="text-[10px] font-bold text-emerald-600">Concluída!</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onContribute(goal)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold transition-colors"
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
