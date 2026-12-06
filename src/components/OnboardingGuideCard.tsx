import { useState } from 'react';
import { ArrowRight, CheckCircle2, ChevronDown, ChevronUp, Compass } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { GuideStep } from '../lib/onboardingGuide';

interface OnboardingGuideCardProps {
  onExecuteStep: (step: GuideStep) => void;
}

export function OnboardingGuideCard({ onExecuteStep }: OnboardingGuideCardProps) {
  const {
    guideEnabled,
    toggleGuideMode,
    setGuideEnabled,
    onboardingGuide,
    activeGuideStep,
  } = useApp();

  const [expandedList, setExpandedList] = useState(false);

  return (
    <section
      aria-label="Guia Passo a Passo do FamiCash"
      className={`rounded-2xl border transition-all ${
        guideEnabled
          ? 'bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/60 border-emerald-200/90 p-2.5 space-y-2 shadow-xs'
          : 'bg-white border-slate-200/80 px-2.5 py-2'
      }`}
    >
      {/* Persistent Home On/Off Switch Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
              guideEnabled
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="text-[11px] font-extrabold text-slate-900 truncate">
                Modo Guia Passo a Passo
              </p>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold shrink-0 ${
                  onboardingGuide.allCompleted
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {onboardingGuide.completedCount}/{onboardingGuide.totalCount}
              </span>
            </div>
            {!guideEnabled && (
              <p className="text-[9.5px] text-slate-400 truncate">
                Ative para piscar a sequência ideal de preenchimento
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={guideEnabled}
          aria-label="Habilitar ou desabilitar Modo Guia passo a passo"
          onClick={toggleGuideMode}
          className="inline-flex items-center gap-1.5 shrink-0"
        >
          <span
            className={`text-[10px] font-bold ${
              guideEnabled ? 'text-emerald-700' : 'text-slate-400'
            }`}
          >
            {guideEnabled ? 'Ativado' : 'Desativado'}
          </span>
          <span
            className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
              guideEnabled ? 'bg-emerald-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`w-4 h-4 rounded-full bg-white shadow-xs transition-transform ${
                guideEnabled ? 'translate-x-4' : 'translate-x-0'
              }`}
            />
          </span>
        </button>
      </div>

      {/* Active Guide Content */}
      {guideEnabled && (
        <div className="space-y-2">
          {/* Progress Bar */}
          <div className="w-full h-1.5 rounded-full bg-emerald-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-300"
              style={{ width: `${onboardingGuide.progressPercent}%` }}
            />
          </div>

          {activeGuideStep ? (
            <div className="rounded-xl bg-white border border-emerald-200/80 p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping shrink-0" />
                  <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-emerald-700">
                    Passo {activeGuideStep.order} de {onboardingGuide.totalCount}
                  </span>
                </div>
                <p className="text-xs font-extrabold text-slate-900 truncate">
                  {activeGuideStep.title}
                </p>
                <p className="text-[10px] text-slate-500 leading-snug">
                  {activeGuideStep.description}
                </p>
              </div>

              <button
                type="button"
                onClick={() => onExecuteStep(activeGuideStep)}
                className="guide-pulse-target inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold shrink-0 transition-colors"
              >
                <span>{activeGuideStep.actionLabel}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <div className="rounded-xl bg-white border border-emerald-200 p-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] font-extrabold text-emerald-950 truncate">
                    Sequência inicial 100% concluída!
                  </p>
                  <p className="text-[10px] text-emerald-700 truncate">
                    Você já pode desativar o Modo Guia se quiser.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideEnabled(false)}
                className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-bold shrink-0"
              >
                Desativar
              </button>
            </div>
          )}

          {/* Expandable Full Sequence */}
          <button
            type="button"
            onClick={() => setExpandedList((prev) => !prev)}
            className="w-full flex items-center justify-between px-1 text-[10px] font-bold text-emerald-800 hover:text-emerald-950"
          >
            <span>
              {expandedList ? 'Ocultar sequência completa' : 'Ver sequência completa dos passos'}
            </span>
            {expandedList ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {expandedList && (
            <div className="space-y-1 pt-0.5">
              {onboardingGuide.steps.map((step) => {
                const isActive = activeGuideStep?.id === step.id;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => onExecuteStep(step)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-left transition-all ${
                      isActive
                        ? 'guide-pulse-target bg-emerald-50 border-emerald-400 text-emerald-950'
                        : step.completed
                        ? 'bg-white/80 border-slate-100 text-slate-500'
                        : 'bg-white border-slate-200/80 text-slate-800 hover:border-emerald-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {step.completed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <span
                          className={`w-4 h-4 rounded-full text-[9.5px] font-extrabold flex items-center justify-center shrink-0 ${
                            isActive
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {step.order}
                        </span>
                      )}
                      <span
                        className={`text-[11px] font-bold truncate ${
                          step.completed ? 'line-through text-slate-400' : ''
                        }`}
                      >
                        {step.title}
                      </span>
                    </div>
                    <span className="text-[10px] font-bold text-emerald-700 shrink-0">
                      {step.completed ? 'Feito' : step.actionLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
