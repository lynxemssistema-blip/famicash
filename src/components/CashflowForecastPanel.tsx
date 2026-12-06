import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Plus,
  Repeat,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  detectRecurringSubscriptions,
  type DetectedSubscription,
} from '../lib/cashflowForecast';
import { formatDateBR, formatDisplayCurrency } from '../lib/format';

export function CashflowForecastPanel() {
  const {
    workspace,
    cashflowForecast,
    rollingTransactions,
    scheduledItems,
    hideValues,
    addScheduledItem,
    showToast,
  } = useApp();

  const [horizonDays, setHorizonDays] = useState<30 | 60 | 90>(90);
  const [trackingKey, setTrackingKey] = useState<string | null>(null);

  const detectedSubscriptions = useMemo(
    () => detectRecurringSubscriptions(rollingTransactions, scheduledItems),
    [rollingTransactions, scheduledItems]
  );

  const visiblePoints = useMemo(
    () => cashflowForecast.timelinePoints.filter((p) => p.dayOffset <= horizonDays),
    [cashflowForecast.timelinePoints, horizonDays]
  );

  const selectedProjected =
    horizonDays === 30
      ? cashflowForecast.projected30
      : horizonDays === 60
      ? cashflowForecast.projected60
      : cashflowForecast.projected90;

  // Lightweight responsive SVG polyline coordinates (viewBox 0 0 320 96)
  const svgChart = useMemo(() => {
    if (visiblePoints.length < 2) {
      return { path: 'M 8,48 L 312,48', zeroY: 48 };
    }
    const vals = visiblePoints.map((p) => p.balance);
    const minVal = Math.min(0, ...vals);
    const maxVal = Math.max(0, ...vals);
    const span = Math.max(1, maxVal - minVal);
    const padX = 8;
    const padY = 10;
    const w = 320 - padX * 2;
    const h = 96 - padY * 2;

    const pts = visiblePoints.map((p, idx) => {
      const x = padX + (idx / (visiblePoints.length - 1)) * w;
      const y = padY + (1 - (p.balance - minVal) / span) * h;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

    const zeroY = padY + (1 - (0 - minVal) / span) * h;
    return { path: `M ${pts.join(' L ')}`, zeroY: Number(zeroY.toFixed(1)) };
  }, [visiblePoints]);

  async function handleTrackSubscription(sub: DetectedSubscription) {
    setTrackingKey(sub.key);
    try {
      const todayDay = Number(sub.lastDateIso.slice(8, 10)) || 10;
      const now = new Date();
      const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, Math.min(28, todayDay));
      const nextDueIso = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(
        2,
        '0'
      )}-${String(nextMonth.getDate()).padStart(2, '0')}`;

      await addScheduledItem({
        group_id: workspace.type === 'group' ? workspace.group.id : null,
        bank_account_id: null,
        category_id: sub.categoryId,
        kind: 'recurring',
        type: 'expense',
        title: sub.name,
        amount: sub.monthlyCost,
        total_installments: null,
        due_day: Math.min(28, todayDay),
        next_due_date: nextDueIso,
        notes: 'Detectado automaticamente no extrato',
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao monitorar assinatura.', 'error');
    } finally {
      setTrackingKey(null);
    }
  }

  return (
    <div className="space-y-3">
      {/* 30 / 60 / 90d Forecast Card */}
      <section className="bg-white rounded-2xl border border-slate-100 p-3 space-y-2.5 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-xs font-extrabold text-slate-900">
              Previsão de Saldo (30 / 60 / 90d)
            </h3>
            <p className="text-[10px] text-slate-500 truncate">
              Base: {cashflowForecast.balanceSourceLabel} (
              {formatDisplayCurrency(cashflowForecast.startingBalance, hideValues)})
            </p>
          </div>

          <div className="flex items-center bg-slate-100 rounded-lg p-0.5 text-[10px] font-bold shrink-0">
            {([30, 60, 90] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setHorizonDays(days)}
                className={`px-2 py-1 rounded-md transition-colors ${
                  horizonDays === days ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                {days}d
              </button>
            ))}
          </div>
        </div>

        {/* 3 KPIs */}
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { label: 'Em 30 dias', value: cashflowForecast.projected30 },
              { label: 'Em 60 dias', value: cashflowForecast.projected60 },
              { label: 'Em 90 dias', value: cashflowForecast.projected90 },
            ] as const
          ).map((kpi) => (
            <div
              key={kpi.label}
              className={`rounded-xl border p-2 ${
                kpi.value < 0
                  ? 'bg-rose-50/70 border-rose-200'
                  : 'bg-slate-50 border-slate-100'
              }`}
            >
              <p className="text-[9.5px] font-semibold text-slate-500">{kpi.label}</p>
              <p
                className={`text-xs font-extrabold tabular-nums mt-0.5 ${
                  kpi.value < 0 ? 'text-rose-600' : 'text-emerald-700'
                }`}
              >
                {formatDisplayCurrency(kpi.value, hideValues)}
              </p>
            </div>
          ))}
        </div>

        {/* Inline SVG Cashflow Sparkline */}
        <div className="rounded-xl bg-slate-50 border border-slate-100 p-2">
          <div className="flex items-center justify-between text-[10px] mb-1">
            <span className="font-bold text-slate-600 inline-flex items-center gap-1">
              {selectedProjected >= 0 ? (
                <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5 text-rose-600" />
              )}
              <span>
                {selectedProjected >= 0
                  ? `Sobra prevista em ${horizonDays}d`
                  : `Alerta negativo em ${horizonDays}d`}
              </span>
            </span>
            <span
              className={`font-extrabold tabular-nums ${
                selectedProjected >= 0 ? 'text-emerald-700' : 'text-rose-600'
              }`}
            >
              {formatDisplayCurrency(selectedProjected, hideValues)}
            </span>
          </div>

          <svg viewBox="0 0 320 96" className="w-full h-24 overflow-visible" aria-hidden="true">
            <line
              x1="6"
              y1={svgChart.zeroY}
              x2="314"
              y2={svgChart.zeroY}
              stroke="#cbd5e1"
              strokeWidth="1"
              strokeDasharray="4 3"
            />
            <path
              d={svgChart.path}
              fill="none"
              stroke={selectedProjected >= 0 ? '#059669' : '#e11d48'}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        {cashflowForecast.firstNegativeDate && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-2.5 py-2 flex items-start gap-2 text-[11px] text-rose-900">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <p className="leading-snug">
              Atenção: pelos lançamentos futuros e contas previstas, o saldo fica negativo a partir de{' '}
              <strong>{formatDateBR(cashflowForecast.firstNegativeDate)}</strong> (mínimo de{' '}
              <strong>
                {formatDisplayCurrency(cashflowForecast.lowestPoint.balance, hideValues)}
              </strong>
              ).
            </p>
          </div>
        )}

        {/* Upcoming events list */}
        {cashflowForecast.upcomingEvents.length > 0 && (
          <div className="space-y-1 pt-0.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Próximos impactos previstos
            </p>
            <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
              {cashflowForecast.upcomingEvents.slice(0, 8).map((ev, idx) => (
                <div
                  key={`${ev.dateIso}-${ev.title}-${idx}`}
                  className="flex items-center justify-between gap-2 text-[11px] px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-100"
                >
                  <div className="min-w-0 flex items-center gap-1.5">
                    <CalendarClock className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="text-[10px] font-semibold text-slate-500 shrink-0">
                      {formatDateBR(ev.dateIso).slice(0, 5)}
                    </span>
                    <span className="font-semibold text-slate-800 truncate">{ev.title}</span>
                  </div>
                  <span
                    className={`font-bold tabular-nums shrink-0 ${
                      ev.type === 'income' ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {hideValues
                      ? formatDisplayCurrency(ev.amount, true)
                      : `${ev.type === 'income' ? '+' : '-'} ${formatDisplayCurrency(ev.amount, false)}`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Recurring Subscription Detector */}
      <section className="bg-white rounded-2xl border border-slate-100 p-3 space-y-2 shadow-xs">
        <div className="flex items-center gap-1.5">
          <Repeat className="w-4 h-4 text-indigo-600" />
          <div>
            <h3 className="text-xs font-extrabold text-slate-900">
              Detector de Assinaturas & Recorrentes
            </h3>
            <p className="text-[10px] text-slate-500">
              Cobranças mensais identificadas automaticamente no seu histórico
            </p>
          </div>
        </div>

        {detectedSubscriptions.length === 0 ? (
          <p className="text-[11px] text-slate-500 bg-slate-50 rounded-xl p-2.5">
            Nenhuma assinatura repetida detectada nos últimos meses ainda. Conforme você lança
            faturas e extratos, serviços como Netflix, Spotify e academia aparecem aqui.
          </p>
        ) : (
          <div className="space-y-1.5">
            {detectedSubscriptions.map((sub) => (
              <div
                key={sub.key}
                className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-100 p-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">{sub.name}</p>
                  <p className="text-[10px] text-slate-500 tabular-nums">
                    {formatDisplayCurrency(sub.monthlyCost, hideValues)}/mês •{' '}
                    <strong className="text-slate-700">
                      {formatDisplayCurrency(sub.annualCost, hideValues)}/ano
                    </strong>
                    {sub.monthsObserved > 1 ? ` • ${sub.monthsObserved} meses` : ''}
                  </p>
                </div>

                {sub.alreadyTracked ? (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-[10px] font-bold shrink-0">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Monitorada</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={trackingKey === sub.key}
                    onClick={() => handleTrackSubscription(sub)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[10px] font-bold shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{trackingKey === sub.key ? 'Salvando...' : 'Monitorar'}</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
