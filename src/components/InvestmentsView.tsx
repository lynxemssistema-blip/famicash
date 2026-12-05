import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  BookOpen,
  Calculator,
  CheckCircle2,
  Coins,
  Info,
  Landmark,
  Lightbulb,
  Lock,
  PiggyBank,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDateBR, parseCurrencyInput } from '../lib/format';
import {
  compareAllInvestments,
  DEFAULT_MARKET_RATES,
  formatTermLabelBR,
  getProductGuide,
  INVESTMENT_PRODUCT_GUIDES,
  simulateInvestment,
  type InvestmentProductId,
  type InvestmentTermUnit,
  type MarketRates,
} from '../lib/investments';
import { fetchOfficialMarketRates } from '../services/investmentRatesService';
import type { InvestmentSimulation } from '../types/database';

type InvestSubTab = 'simulate' | 'compare' | 'saved_guide';

const TERM_PRESETS: Array<{ label: string; value: number; unit: InvestmentTermUnit }> = [
  { label: '20 dias', value: 20, unit: 'days' },
  { label: '6 meses', value: 6, unit: 'months' },
  { label: '1 ano', value: 1, unit: 'years' },
  { label: '2 anos', value: 2, unit: 'years' },
  { label: '5 anos', value: 5, unit: 'years' },
];

export function InvestmentsView() {
  const {
    workspace,
    isSharedGroup,
    activeSpaceName,
    investmentSimulations,
    addInvestmentSimulation,
    deleteInvestmentSimulation,
    setActiveTab,
    showToast,
  } = useApp();

  const [subTab, setSubTab] = useState<InvestSubTab>('simulate');
  const [rates, setRates] = useState<MarketRates>(DEFAULT_MARKET_RATES);
  const [loadingRates, setLoadingRates] = useState(true);
  const [ratesExpanded, setRatesExpanded] = useState(false);

  // Simulator state
  const [productId, setProductId] = useState<InvestmentProductId>('cdb');
  const [initialAmountInput, setInitialAmountInput] = useState('1000,00');
  const [monthlyInput, setMonthlyInput] = useState('200,00');
  const [termValue, setTermValue] = useState(1);
  const [termUnit, setTermUnit] = useState<InvestmentTermUnit>('years');
  const [customRate, setCustomRate] = useState<number>(100);

  // Save simulation form
  const [saveOpen, setSaveOpen] = useState(false);
  const [simTitle, setSimTitle] = useState('');
  const [simNotes, setSimNotes] = useState('');
  const [savingSim, setSavingSim] = useState(false);

  useEffect(() => {
    let active = true;
    fetchOfficialMarketRates()
      .then((loaded) => {
        if (active) setRates(loaded);
      })
      .finally(() => {
        if (active) setLoadingRates(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleRefreshRates() {
    setLoadingRates(true);
    try {
      const fresh = await fetchOfficialMarketRates(true);
      setRates(fresh);
      showToast(
        fresh.source === 'bcb'
          ? 'Taxas oficiais atualizadas direto do Banco Central!'
          : 'Taxas de referência de mercado aplicadas.',
        'info'
      );
    } finally {
      setLoadingRates(false);
    }
  }

  function handleSelectProduct(nextId: InvestmentProductId) {
    setProductId(nextId);
    const guide = getProductGuide(nextId);
    setCustomRate(guide.defaultCustomRate);
  }

  const initialAmount = useMemo(
    () => parseCurrencyInput(initialAmountInput),
    [initialAmountInput]
  );
  const monthlyContribution = useMemo(
    () => parseCurrencyInput(monthlyInput),
    [monthlyInput]
  );

  const selectedGuide = useMemo(() => getProductGuide(productId), [productId]);

  const simulation = useMemo(
    () =>
      simulateInvestment({
        productId,
        initialAmount,
        monthlyContribution,
        termValue,
        termUnit,
        customRate: selectedGuide.rateEditable ? customRate : null,
        rates,
      }),
    [productId, initialAmount, monthlyContribution, termValue, termUnit, customRate, selectedGuide, rates]
  );

  const poupancaReference = useMemo(
    () =>
      simulateInvestment({
        productId: 'poupanca',
        initialAmount,
        monthlyContribution,
        termValue,
        termUnit,
        rates,
      }),
    [initialAmount, monthlyContribution, termValue, termUnit, rates]
  );

  const comparedList = useMemo(
    () =>
      compareAllInvestments({
        initialAmount,
        monthlyContribution,
        termValue,
        termUnit,
        rates,
      }),
    [initialAmount, monthlyContribution, termValue, termUnit, rates]
  );

  const diffVsPoupanca = Math.round((simulation.netBalance - poupancaReference.netBalance) * 100) / 100;

  async function handleSaveSimulation(e: FormEvent) {
    e.preventDefault();
    if (initialAmount <= 0 && monthlyContribution <= 0) {
      showToast('Informe um valor inicial ou mensal maior que zero.', 'error');
      return;
    }
    const cleanTitle =
      simTitle.trim() ||
      `${selectedGuide.shortName} • ${formatTermLabelBR(termValue, termUnit)}`;
    setSavingSim(true);
    try {
      await addInvestmentSimulation({
        group_id: workspace.type === 'group' ? workspace.group.id : null,
        title: cleanTitle,
        product_id: productId,
        initial_amount: initialAmount,
        monthly_contribution: monthlyContribution,
        term_value: Math.max(1, Math.round(termValue)),
        term_unit: termUnit,
        custom_rate: selectedGuide.rateEditable ? customRate : null,
        selic_rate: rates.selic,
        cdi_rate: rates.cdi,
        ipca_rate: rates.ipca,
        tr_rate: rates.trMonthly,
        notes: simNotes.trim(),
      });
      setSaveOpen(false);
      setSimTitle('');
      setSimNotes('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar simulação.', 'error');
    } finally {
      setSavingSim(false);
    }
  }

  function handleLoadSimulation(sim: InvestmentSimulation) {
    setProductId(sim.product_id);
    setInitialAmountInput(sim.initial_amount.toFixed(2).replace('.', ','));
    setMonthlyInput(sim.monthly_contribution.toFixed(2).replace('.', ','));
    setTermValue(sim.term_value);
    setTermUnit(sim.term_unit);
    const guide = getProductGuide(sim.product_id);
    setCustomRate(sim.custom_rate ?? guide.defaultCustomRate);
    setRates((prev) => ({
      ...prev,
      selic: sim.selic_rate,
      cdi: sim.cdi_rate,
      ipca: sim.ipca_rate,
      trMonthly: sim.tr_rate,
    }));
    setSubTab('simulate');
    showToast(`Simulação "${sim.title}" carregada!`, 'info');
  }

  return (
    <div className="space-y-3.5 pb-6">
      {/* Header Card */}
      <div className="bg-gradient-to-br from-emerald-950 via-emerald-900 to-slate-900 text-white rounded-3xl p-4 shadow-md space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('home')}
              aria-label="Voltar para o início"
              className="w-9 h-9 rounded-2xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-emerald-300 shrink-0" />
                <h1 className="text-base font-extrabold tracking-tight truncate">
                  Simulador de Investimentos
                </h1>
              </div>
              <p className="text-[11px] text-emerald-100/80">
                100% liberado na Versão Grátis • Cálculo real com impostos
              </p>
            </div>
          </div>

          <span className="px-2.5 py-1 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold shrink-0">
            Grátis
          </span>
        </div>

        {/* Workspace Visibility Pill */}
        <div className="rounded-2xl bg-white/10 border border-white/15 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 min-w-0">
            {isSharedGroup ? (
              <Users className="w-4 h-4 text-sky-300 shrink-0" />
            ) : (
              <Lock className="w-4 h-4 text-emerald-300 shrink-0" />
            )}
            <span className="truncate">
              {isSharedGroup ? (
                <>
                  Simulando no grupo <strong>{activeSpaceName}</strong> (todos veem o que salvar)
                </>
              ) : (
                <>
                  Simulando na <strong>Conta Privada</strong> (só você vê suas simulações)
                </>
              )}
            </span>
          </div>
        </div>

        {/* Official Reference Rates Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-black/25 rounded-2xl px-3 py-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <span>
              Selic: <strong className="text-emerald-300">{rates.selic.toFixed(2).replace('.', ',')}%</strong>
            </span>
            <span>
              CDI: <strong className="text-emerald-300">{rates.cdi.toFixed(2).replace('.', ',')}%</strong>
            </span>
            <span>
              IPCA 12m: <strong className="text-amber-300">{rates.ipca.toFixed(2).replace('.', ',')}%</strong>
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleRefreshRates}
              disabled={loadingRates}
              title="Atualizar taxas oficiais do Banco Central"
              className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold inline-flex items-center gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${loadingRates ? 'animate-spin' : ''}`} />
              <span>BCB</span>
            </button>
            <button
              type="button"
              onClick={() => setRatesExpanded((v) => !v)}
              className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold"
            >
              {ratesExpanded ? 'Fechar taxas' : 'Ajustar'}
            </button>
          </div>
        </div>

        {ratesExpanded && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-white/10 rounded-2xl p-2.5 text-[11px]">
            <div>
              <label className="block text-[10px] text-emerald-100 mb-0.5">Selic (% a.a.)</label>
              <input
                type="number"
                step="0.05"
                min={0}
                max={40}
                value={rates.selic}
                onChange={(e) =>
                  setRates((prev) => ({
                    ...prev,
                    selic: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full px-2 py-1 rounded-lg bg-white text-slate-900 font-bold text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[10px] text-emerald-100 mb-0.5">CDI (% a.a.)</label>
              <input
                type="number"
                step="0.05"
                min={0}
                max={40}
                value={rates.cdi}
                onChange={(e) =>
                  setRates((prev) => ({
                    ...prev,
                    cdi: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full px-2 py-1 rounded-lg bg-white text-slate-900 font-bold text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[10px] text-emerald-100 mb-0.5">IPCA (% a.a.)</label>
              <input
                type="number"
                step="0.05"
                min={0}
                max={30}
                value={rates.ipca}
                onChange={(e) =>
                  setRates((prev) => ({
                    ...prev,
                    ipca: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full px-2 py-1 rounded-lg bg-white text-slate-900 font-bold text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[10px] text-emerald-100 mb-0.5">TR (% mês)</label>
              <input
                type="number"
                step="0.01"
                min={0}
                max={5}
                value={rates.trMonthly}
                onChange={(e) =>
                  setRates((prev) => ({
                    ...prev,
                    trMonthly: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full px-2 py-1 rounded-lg bg-white text-slate-900 font-bold text-xs tabular-nums"
              />
            </div>
          </div>
        )}
      </div>

      {/* Sub-Tabs */}
      <div className="grid grid-cols-3 bg-white border border-slate-200/80 p-1 rounded-2xl text-xs font-bold shadow-xs">
        <button
          type="button"
          onClick={() => setSubTab('simulate')}
          className={`py-2 px-1.5 rounded-xl flex items-center justify-center gap-1 transition-all ${
            subTab === 'simulate' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600'
          }`}
        >
          <Calculator className="w-3.5 h-3.5" />
          <span>Simular</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('compare')}
          className={`py-2 px-1.5 rounded-xl flex items-center justify-center gap-1 transition-all ${
            subTab === 'compare' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600'
          }`}
        >
          <Scale className="w-3.5 h-3.5" />
          <span>Comparar 6</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('saved_guide')}
          className={`py-2 px-1.5 rounded-xl flex items-center justify-center gap-1 transition-all ${
            subTab === 'saved_guide' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>Salvas ({investmentSimulations.length})</span>
        </button>
      </div>

      {/* SUB-TAB 1: SIMULATOR */}
      {subTab === 'simulate' && (
        <div className="space-y-3.5">
          {/* Product Selector Grid */}
          <section className="bg-white rounded-3xl border border-slate-200/80 p-3.5 space-y-2.5">
            <p className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
              <PiggyBank className="w-4 h-4 text-emerald-600" />
              <span>1. Escolha onde quer simular:</span>
            </p>
            <div className="grid grid-cols-2 gap-2">
              {INVESTMENT_PRODUCT_GUIDES.map((item) => {
                const selected = item.id === productId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectProduct(item.id)}
                    className={`p-2.5 rounded-2xl border text-left transition-all ${
                      selected
                        ? 'border-emerald-600 bg-emerald-50/80 ring-2 ring-emerald-500/20'
                        : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100/80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-extrabold text-slate-900 truncate">
                        {item.shortName}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0 ${
                          !item.hasIr
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {item.hasIr ? 'IR Regressivo' : 'Isento IR'}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1 line-clamp-2 leading-snug">
                      {item.badge}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Amount & Term Inputs */}
          <section className="bg-white rounded-3xl border border-slate-200/80 p-3.5 space-y-3 text-xs">
            <p className="font-extrabold text-slate-900 flex items-center gap-1.5">
              <Coins className="w-4 h-4 text-amber-500" />
              <span>2. Valor e prazo desejado:</span>
            </p>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  Valor inicial (R$)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={initialAmountInput}
                  onChange={(e) => setInitialAmountInput(e.target.value)}
                  placeholder="Ex: 1.000,00"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  Guardar todo mês (opcional)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={monthlyInput}
                  onChange={(e) => setMonthlyInput(e.target.value)}
                  placeholder="Ex: 200,00"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <label className="text-[10px] font-bold text-slate-500">
                  Por quanto tempo quer deixar?
                </label>
                <div className="flex flex-wrap gap-1">
                  {TERM_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setTermValue(preset.value);
                        setTermUnit(preset.unit);
                      }}
                      className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-emerald-100 text-[10px] font-bold text-slate-700"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="number"
                  min={1}
                  max={termUnit === 'years' ? 50 : termUnit === 'months' ? 600 : 18250}
                  value={termValue}
                  onChange={(e) => setTermValue(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold tabular-nums"
                />
                <select
                  value={termUnit}
                  onChange={(e) => setTermUnit(e.target.value as InvestmentTermUnit)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold"
                >
                  <option value="days">Dias</option>
                  <option value="months">Meses</option>
                  <option value="years">Anos</option>
                </select>
              </div>
            </div>

            {selectedGuide.rateEditable ? (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-[10px] font-bold text-slate-500">
                    {selectedGuide.rateLabel} ({selectedGuide.rateUnit})
                  </label>
                  <span className="text-[10px] font-bold text-emerald-700">
                    Taxa efetiva bruta: {simulation.effectiveAnnualRate.toFixed(2).replace('.', ',')}% a.a.
                  </span>
                </div>
                <input
                  type="number"
                  min={selectedGuide.minCustomRate}
                  max={selectedGuide.maxCustomRate}
                  step={selectedGuide.stepCustomRate}
                  value={customRate}
                  onChange={(e) => setCustomRate(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold tabular-nums"
                />
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
                Regra oficial da Poupança aplicada automaticamente:{' '}
                <strong>{simulation.effectiveAnnualRate.toFixed(2).replace('.', ',')}% ao ano</strong> (
                {rates.selic > 8.5 ? '0,5% a.m. + TR' : '70% da Selic + TR'}).
              </div>
            )}
          </section>

          {/* Legal Carencia / Alert Banner */}
          {simulation.carenciaWarning && (
            <div className="rounded-2xl bg-amber-50 border border-amber-300 p-3 flex items-start gap-2 text-xs text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed font-medium">{simulation.carenciaWarning}</p>
            </div>
          )}

          {/* Simulated Net Result Card */}
          <section className="bg-white rounded-3xl border-2 border-emerald-500/70 p-4 shadow-sm space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">
                  Resultado Líquido Simulado ({formatTermLabelBR(termValue, termUnit)})
                </p>
                <p className="text-2xl font-black text-slate-900 tabular-nums mt-0.5">
                  {formatCurrency(simulation.netBalance)}
                </p>
                <p className="text-xs font-bold text-emerald-700 mt-0.5 tabular-nums">
                  +{formatCurrency(simulation.netProfit)} de lucro limpo no bolso (
                  +{simulation.netReturnPercent.toFixed(2).replace('.', ',')}%)
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSimTitle(
                    `${selectedGuide.shortName} • ${formatTermLabelBR(termValue, termUnit)}`
                  );
                  setSaveOpen((v) => !v);
                }}
                className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0 shadow-xs"
              >
                <Bookmark className="w-3.5 h-3.5" />
                <span>Salvar</span>
              </button>
            </div>

            {productId !== 'poupanca' && Math.abs(diffVsPoupanca) >= 0.01 && (
              <div
                className={`rounded-2xl px-3 py-2 text-xs font-bold flex items-center gap-1.5 ${
                  diffVsPoupanca > 0
                    ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                    : 'bg-amber-50 text-amber-900 border border-amber-200'
                }`}
              >
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>
                  {diffVsPoupanca > 0
                    ? `Rende ${formatCurrency(diffVsPoupanca)} a mais no bolso que a Poupança no mesmo prazo!`
                    : `Neste cenário específico, fica ${formatCurrency(
                        Math.abs(diffVsPoupanca)
                      )} abaixo da Poupança.`}
                </span>
              </div>
            )}

            {/* Save Simulation Drawer */}
            {saveOpen && (
              <form
                onSubmit={handleSaveSimulation}
                className="rounded-2xl bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs"
              >
                <p className="font-extrabold text-slate-900">
                  {isSharedGroup
                    ? `Salvar no grupo "${activeSpaceName}"`
                    : 'Salvar na sua Conta Privada'}
                </p>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={simTitle}
                  onChange={(e) => setSimTitle(e.target.value)}
                  placeholder="Ex: Reserva de Emergência ou Troca do Carro"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                />
                <input
                  type="text"
                  maxLength={200}
                  value={simNotes}
                  onChange={(e) => setSimNotes(e.target.value)}
                  placeholder="Observação opcional (ex: meta da casa)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSaveOpen(false)}
                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 font-bold text-slate-600"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingSim}
                    className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold"
                  >
                    {savingSim ? 'Salvando...' : 'Confirmar e Salvar'}
                  </button>
                </div>
              </form>
            )}

            {/* Transparent Tax & Breakdown Grid */}
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-[11px]">
              <div className="bg-slate-50 rounded-xl p-2">
                <p className="text-slate-500">Total que saiu do bolso</p>
                <p className="font-extrabold text-slate-900 tabular-nums">
                  {formatCurrency(simulation.totalInvested)}
                </p>
              </div>
              <div className="bg-slate-50 rounded-xl p-2">
                <p className="text-slate-500">Rendimento Bruto</p>
                <p className="font-extrabold text-emerald-700 tabular-nums">
                  +{formatCurrency(simulation.grossProfit)}
                </p>
              </div>
              <div className="bg-slate-50 rounded-xl p-2">
                <p className="text-slate-500">
                  Imposto de Renda{' '}
                  {selectedGuide.hasIr
                    ? `(${simulation.effectiveIrPercent.toFixed(1).replace('.', ',')}%)`
                    : '(Isento)'}
                </p>
                <p className="font-extrabold text-rose-700 tabular-nums">
                  {simulation.irAmount > 0 ? `-${formatCurrency(simulation.irAmount)}` : 'R$ 0,00'}
                </p>
              </div>
              <div className="bg-slate-50 rounded-xl p-2">
                <p className="text-slate-500">IOF + Taxa B3</p>
                <p className="font-extrabold text-rose-700 tabular-nums">
                  {simulation.iofAmount + simulation.b3CustodyFee > 0
                    ? `-${formatCurrency(simulation.iofAmount + simulation.b3CustodyFee)}`
                    : 'R$ 0,00'}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 px-3 py-2 flex items-center justify-between text-[11px]">
              <span className="text-slate-600">
                Poder de compra real (descontando IPCA de {rates.ipca.toFixed(2).replace('.', ',')}%):
              </span>
              <strong className="text-slate-900 tabular-nums">
                {formatCurrency(simulation.realNetBalance)} (
                {simulation.realReturnPercent >= 0 ? '+' : ''}
                {simulation.realReturnPercent.toFixed(2).replace('.', ',')}%)
              </strong>
            </div>
          </section>

          {/* Dynamic Contextual Tips */}
          {simulation.dynamicTips.length > 0 && (
            <section className="bg-sky-50/80 border border-sky-200 rounded-3xl p-3.5 space-y-2 text-xs">
              <p className="font-extrabold text-sky-950 flex items-center gap-1.5">
                <Lightbulb className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Dicas importantes para esta simulação:</span>
              </p>
              <ul className="space-y-1.5 text-[11px] text-sky-950 leading-relaxed">
                {simulation.dynamicTips.map((tip) => (
                  <li key={tip} className="flex items-start gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-sky-600 shrink-0 mt-0.5" />
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Plain Language Product Guide Card */}
          <section className="bg-white border border-slate-200/80 rounded-3xl p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Landmark className="w-4 h-4 text-emerald-600 shrink-0" />
                <h2 className="font-extrabold text-slate-900">
                  Entenda em linguagem simples: {selectedGuide.shortName}
                </h2>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                {selectedGuide.badge}
              </span>
            </div>

            <p className="text-slate-700 font-semibold">{selectedGuide.tagline}</p>

            <div className="space-y-2 text-[11px] text-slate-600 leading-relaxed">
              <p>
                <strong className="text-slate-900">Como funciona:</strong> {selectedGuide.howItWorks}
              </p>
              <p>
                <strong className="text-slate-900">Quando pode sacar:</strong>{' '}
                {selectedGuide.whenCanWithdraw}
              </p>
              <p>
                <strong className="text-slate-900">Impostos e taxas:</strong>{' '}
                {selectedGuide.taxesPlain}
              </p>
              <p>
                <strong className="text-slate-900">Segurança:</strong> {selectedGuide.safetyPlain}
              </p>
              <p>
                <strong className="text-slate-900">Para quem serve:</strong> {selectedGuide.bestFor}
              </p>
            </div>
          </section>
        </div>
      )}

      {/* SUB-TAB 2: COMPARE ALL 6 */}
      {subTab === 'compare' && (
        <section className="space-y-2.5">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-3 text-xs text-slate-600">
            Comparando <strong>{formatCurrency(initialAmount)}</strong> iniciais +{' '}
            <strong>{formatCurrency(monthlyContribution)}/mês</strong> por{' '}
            <strong>{formatTermLabelBR(termValue, termUnit)}</strong> (já descontando IR, IOF e B3):
          </div>

          {comparedList.map((item, idx) => (
            <div
              key={item.product.id}
              className={`bg-white rounded-3xl border p-3.5 space-y-2 text-xs ${
                item.isBestOption
                  ? 'border-emerald-500 ring-2 ring-emerald-500/15'
                  : 'border-slate-200/80'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-slate-900 text-white text-[10px] font-extrabold flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <p className="font-extrabold text-slate-900 truncate">
                      {item.product.shortName}
                    </p>
                    {item.isBestOption && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                        Maior retorno líquido
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Taxa efetiva: {item.effectiveAnnualRate.toFixed(2).replace('.', ',')}% a.a. •{' '}
                    {item.product.hasIr ? 'Com IR' : 'Isento de IR'}
                  </p>
                </div>

                <div className="text-right shrink-0">
                  <p className="text-sm font-black text-slate-900 tabular-nums">
                    {formatCurrency(item.netBalance)}
                  </p>
                  <p className="text-[11px] font-bold text-emerald-700 tabular-nums">
                    +{formatCurrency(item.netProfit)}
                  </p>
                </div>
              </div>

              {item.carenciaWarning && (
                <p className="text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5">
                  {item.carenciaWarning}
                </p>
              )}

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 text-[11px]">
                <span className="text-slate-600">
                  Impostos/taxas: <strong>{formatCurrency(item.totalTaxesAndFees)}</strong>
                  {item.product.id !== 'poupanca' && item.extraVsPoupanca > 0
                    ? ` • +${formatCurrency(item.extraVsPoupanca)} vs Poupança`
                    : ''}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    handleSelectProduct(item.product.id);
                    setSubTab('simulate');
                  }}
                  className="px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold"
                >
                  Simular este
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* SUB-TAB 3: SAVED SIMULATIONS + COMPLETE BEGINNER GUIDE */}
      {subTab === 'saved_guide' && (
        <div className="space-y-4">
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                {isSharedGroup
                  ? `Simulações salvas no grupo (${investmentSimulations.length})`
                  : `Suas simulações salvas (${investmentSimulations.length})`}
              </h2>
            </div>

            {investmentSimulations.length === 0 ? (
              <div className="bg-white rounded-3xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 space-y-2">
                <p>
                  Nenhuma simulação salva neste espaço ainda.
                  {isSharedGroup
                    ? ' Tudo o que qualquer membro salvar aqui aparece para o grupo inteiro!'
                    : ' Faça um cálculo na aba Simular e toque em Salvar.'}
                </p>
              </div>
            ) : (
              investmentSimulations.map((sim) => {
                const simCalc = simulateInvestment({
                  productId: sim.product_id,
                  initialAmount: sim.initial_amount,
                  monthlyContribution: sim.monthly_contribution,
                  termValue: sim.term_value,
                  termUnit: sim.term_unit,
                  customRate: sim.custom_rate,
                  rates: {
                    selic: sim.selic_rate,
                    cdi: sim.cdi_rate,
                    ipca: sim.ipca_rate,
                    trMonthly: sim.tr_rate,
                    updatedAt: sim.created_at,
                    source: 'fallback',
                  },
                });
                return (
                  <div
                    key={sim.id}
                    className="bg-white rounded-3xl border border-slate-200/80 p-3.5 space-y-2 text-xs shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-extrabold text-slate-900 truncate">{sim.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {simCalc.product.shortName} •{' '}
                          {formatTermLabelBR(sim.term_value, sim.term_unit)} •{' '}
                          {formatDateBR(sim.created_at)}
                        </p>
                        {isSharedGroup && sim.creator_name && (
                          <p className="text-[10px] font-semibold text-sky-700 mt-0.5">
                            Criada por {sim.creator_name}
                          </p>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-sm font-black text-emerald-700 tabular-nums">
                          {formatCurrency(simCalc.netBalance)}
                        </p>
                        <p className="text-[10px] text-slate-500 tabular-nums">
                          Lucro +{formatCurrency(simCalc.netProfit)}
                        </p>
                      </div>
                    </div>

                    {sim.notes && (
                      <p className="text-[11px] text-slate-600 bg-slate-50 rounded-xl px-2.5 py-1.5">
                        {sim.notes}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => handleLoadSimulation(sim)}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                      >
                        Abrir no Simulador
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteInvestmentSimulation(sim.id)}
                        className="p-1.5 rounded-xl text-rose-600 hover:bg-rose-50"
                        title="Excluir simulação"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </section>

          {/* Beginner Guide for All 6 Investments */}
          <section className="space-y-2.5">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              Guia Descomplicado: Os 6 Investimentos
            </h2>

            <div className="bg-emerald-50 border border-emerald-200 rounded-3xl p-3.5 text-xs text-emerald-950 space-y-1.5">
              <p className="font-extrabold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>3 Regras de Ouro antes de começar:</span>
              </p>
              <p className="text-[11px] leading-relaxed">
                1) Monte primeiro sua <strong>Reserva de Emergência</strong> (de 3 a 6 meses dos seus gastos em Tesouro Selic ou CDB com liquidez diária).{' '}
                2) O <strong>FGC</strong> protege até R$ 250 mil por CPF e instituição em Poupança, CDB, LCI e LCA.{' '}
                3) Nunca deixe o dinheiro parado na conta corrente sem render.
              </p>
            </div>

            {INVESTMENT_PRODUCT_GUIDES.map((guide) => (
              <div
                key={guide.id}
                className="bg-white border border-slate-200/80 rounded-3xl p-3.5 space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-extrabold text-slate-900">{guide.name}</p>
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold shrink-0">
                    {guide.badge}
                  </span>
                </div>
                <p className="text-[11px] font-semibold text-emerald-800">{guide.tagline}</p>
                <p className="text-[11px] text-slate-600 leading-relaxed">{guide.howItWorks}</p>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  <strong>Saque:</strong> {guide.whenCanWithdraw}
                </p>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  <strong>Impostos:</strong> {guide.taxesPlain}
                </p>
              </div>
            ))}
          </section>
        </div>
      )}

      {/* Legal Disclaimer (Compliance CVM) */}
      <footer className="rounded-2xl bg-slate-100 border border-slate-200 p-3 flex items-start gap-2 text-[10px] text-slate-600 leading-relaxed">
        <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
        <p>
          <strong>Aviso educativo:</strong> os valores apresentados são projeções estimadas com
          base nas regras tributárias vigentes no Brasil (IOF, IR regressivo e taxa de custódia B3)
          e taxas de referência informadas. Têm caráter exclusivamente informativo e educativo, não
          constituindo recomendação de investimento nem garantia de retorno futuro.
        </p>
      </footer>
    </div>
  );
}
