export type InvestmentProductId =
  | 'poupanca'
  | 'cdb'
  | 'tesouro_selic'
  | 'lci_lca'
  | 'tesouro_ipca'
  | 'tesouro_prefixado';

export type InvestmentTermUnit = 'days' | 'months' | 'years';

export interface MarketRates {
  selic: number; // % ao ano
  cdi: number; // % ao ano
  ipca: number; // % ao ano
  trMonthly: number; // % ao mês
  updatedAt: string;
  source: 'bcb' | 'fallback';
}

export const DEFAULT_MARKET_RATES: MarketRates = {
  selic: 13.75,
  cdi: 13.65,
  ipca: 4.63,
  trMonthly: 0.1,
  updatedAt: '2026-12-05T12:00:00Z',
  source: 'fallback',
};

/**
 * Tabela Regressiva oficial de IOF (Decreto nº 6.306/2007):
 * incide sobre o lucro quando o dinheiro é resgatado antes de completar 30 dias.
 */
export const IOF_REGRESSIVE_TABLE: readonly number[] = [
  1.0, // dia 0 (ajuste)
  0.96, 0.93, 0.9, 0.86, 0.83, 0.8, 0.76, 0.73, 0.7, 0.66,
  0.63, 0.6, 0.56, 0.53, 0.5, 0.46, 0.43, 0.4, 0.36, 0.33,
  0.3, 0.26, 0.23, 0.2, 0.16, 0.13, 0.1, 0.06, 0.03,
];

export interface InvestmentProductGuide {
  id: InvestmentProductId;
  name: string;
  shortName: string;
  badge: string;
  tagline: string;
  howItWorks: string;
  whenCanWithdraw: string;
  taxesPlain: string;
  safetyPlain: string;
  bestFor: string;
  rateLabel: string;
  rateUnit: '% do CDI' | '% a.a. acima da Selic' | '% a.a. acima da inflação' | '% ao ano fixo' | 'Regra oficial (Automática)';
  rateEditable: boolean;
  defaultCustomRate: number;
  minCustomRate: number;
  maxCustomRate: number;
  stepCustomRate: number;
  hasIof: boolean;
  hasIr: boolean;
  hasB3Custody: boolean;
  selicB3ExemptionLimit: number;
  minCarenciaDays: number;
}

export const INVESTMENT_PRODUCT_GUIDES: readonly InvestmentProductGuide[] = [
  {
    id: 'cdb',
    name: 'CDB (Certificado de Depósito Bancário)',
    shortName: 'CDB',
    badge: 'Popular e Seguro',
    tagline: 'Você empresta para o banco e recebe juros todo dia útil.',
    howItWorks:
      'Funciona como um “empréstimo” que você faz ao banco. Em troca, ele paga um percentual do CDI (ex.: 100% do CDI, que anda colado na Selic). Bem fácil de encontrar nos bancos digitais e grandes bancos.',
    whenCanWithdraw:
      'Se escolher CDB com liquidez diária, pode resgatar em qualquer dia útil. CDBs sem liquidez diária só liberam no vencimento.',
    taxesPlain:
      'Imposto de Renda cobrado só sobre o lucro (de 22,5% até 180 dias caindo até 15% após 2 anos), já descontado direto pelo banco na hora do saque. Se sacar antes de 30 dias, também tem IOF sobre o lucro. Não tem taxa da B3.',
    safetyPlain:
      'Protegido pelo FGC (Fundo Garantidor de Créditos) em até R$ 250 mil por CPF e instituição.',
    bestFor: 'Reserva de emergência e objetivos de curto/médio prazo (ex.: viagem, troca de carro).',
    rateLabel: 'Percentual do CDI',
    rateUnit: '% do CDI',
    rateEditable: true,
    defaultCustomRate: 100,
    minCustomRate: 70,
    maxCustomRate: 150,
    stepCustomRate: 1,
    hasIof: true,
    hasIr: true,
    hasB3Custody: false,
    selicB3ExemptionLimit: 0,
    minCarenciaDays: 0,
  },
  {
    id: 'tesouro_selic',
    name: 'Tesouro Selic',
    shortName: 'Tesouro Selic',
    badge: 'Mais Seguro do País',
    tagline: 'Você empresta para o Governo Federal com rendimento diário.',
    howItWorks:
      'É o título público mais simples do Brasil. Seu dinheiro rende acompanhando a taxa Selic (os juros básicos definidos pelo Banco Central) praticamente sem oscilações.',
    whenCanWithdraw:
      'Liquidez diária: em dias úteis costuma cair na conta no mesmo dia ou no dia seguinte (D+0/D+1).',
    taxesPlain:
      'Imposto de Renda só sobre o lucro (22,5% a 15%) e IOF antes de 30 dias. A Bolsa (B3) cobra 0,20% ao ano de custódia, mas para Tesouro Selic existe isenção total até R$ 10.000,00 por CPF (cobra só sobre o que passar disso).',
    safetyPlain:
      'Garantido 100% pelo Tesouro Nacional (risco soberano do Governo Federal — ainda mais seguro que bancos).',
    bestFor: 'Reserva de emergência da família e dinheiro que precisa de segurança máxima.',
    rateLabel: 'Taxa extra além da Selic',
    rateUnit: '% a.a. acima da Selic',
    rateEditable: true,
    defaultCustomRate: 0.05,
    minCustomRate: 0,
    maxCustomRate: 1,
    stepCustomRate: 0.01,
    hasIof: true,
    hasIr: true,
    hasB3Custody: true,
    selicB3ExemptionLimit: 10000,
    minCarenciaDays: 0,
  },
  {
    id: 'lci_lca',
    name: 'LCI / LCA',
    shortName: 'LCI / LCA',
    badge: 'Zero Imposto',
    tagline: 'Dinheiro investido em imóveis ou agro sem pagar Imposto de Renda.',
    howItWorks:
      'Você empresta dinheiro para um banco financiar imóveis (LCI) ou o agronegócio (LCA). Como é incentivo do governo para esses setores, você fica livre de Imposto de Renda.',
    whenCanWithdraw:
      'Atenção à carência: pela regra do Banco Central/CMN (Resolução nº 5.215), LCI/LCA pós ou prefixada tem prazo mínimo de 6 meses sem poder sacar antes. Depois do vencimento cai na conta.',
    taxesPlain:
      '100% ISENTO de Imposto de Renda e de IOF para pessoa física, e não paga taxa B3. Por isso, uma LCI de 90% do CDI muitas vezes rende no bolso mais do que um CDB de 105% do CDI!',
    safetyPlain:
      'Protegido pelo FGC (Fundo Garantidor de Créditos) em até R$ 250 mil por CPF e instituição.',
    bestFor: 'Quem já tem reserva de emergência e pode deixar o dinheiro parado por pelo menos 6 meses a 2 anos.',
    rateLabel: 'Percentual do CDI (Isento)',
    rateUnit: '% do CDI',
    rateEditable: true,
    defaultCustomRate: 90,
    minCustomRate: 70,
    maxCustomRate: 120,
    stepCustomRate: 1,
    hasIof: false,
    hasIr: false,
    hasB3Custody: false,
    selicB3ExemptionLimit: 0,
    minCarenciaDays: 180,
  },
  {
    id: 'poupanca',
    name: 'Poupança',
    shortName: 'Poupança',
    badge: 'Tradicional',
    tagline: 'A caderneta clássica que quase todo brasileiro conhece.',
    howItWorks:
      'Regra única no Brasil definida por lei: quando a Selic está acima de 8,5% ao ano, rende 0,5% ao mês + TR; quando a Selic está igual ou abaixo de 8,5%, rende 70% da Selic + TR. IMPORTANTE: só credita o rendimento no dia do “aniversário” mensal (se sacar antes de completar 30 dias, ganha R$ 0).',
    whenCanWithdraw:
      'A qualquer hora, inclusive fins de semana direto no app ou caixa eletrônico (perdendo o rendimento do mês quebrado).',
    taxesPlain:
      'Isenta de Imposto de Renda, IOF e taxa B3 — mas mesmo sem imposto, costuma perder no bolso para CDB, Tesouro Selic e LCI/LCA quando a Selic está alta.',
    safetyPlain: 'Protegida pelo FGC até R$ 250 mil por CPF e instituição.',
    bestFor: 'Dinheiro de giro rapidinho, mas vale comparar sempre com CDB 100% CDI ou Tesouro Selic.',
    rateLabel: 'Rendimento por lei',
    rateUnit: 'Regra oficial (Automática)',
    rateEditable: false,
    defaultCustomRate: 0,
    minCustomRate: 0,
    maxCustomRate: 0,
    stepCustomRate: 0,
    hasIof: false,
    hasIr: false,
    hasB3Custody: false,
    selicB3ExemptionLimit: 0,
    minCarenciaDays: 30,
  },
  {
    id: 'tesouro_ipca',
    name: 'Tesouro IPCA+',
    shortName: 'Tesouro IPCA+',
    badge: 'Protege da Inflação',
    tagline: 'Garante seu poder de compra + juros reais todos os anos.',
    howItWorks:
      'Rende a inflação oficial (IPCA) somada a uma taxa fixa combinada na compra (ex.: IPCA + 6,5% ao ano). Assim os preços do mercado podem subir, mas seu dinheiro sempre cresce acima deles.',
    whenCanWithdraw:
      'Ideal levar até o vencimento. Se sacar antes, o preço varia todo dia (marcação a mercado) e você pode ganhar mais ou até perder parte do valor se os juros subirem.',
    taxesPlain:
      'Imposto de Renda regressivo só sobre o lucro (22,5% até 15% acima de 2 anos), IOF nos primeiros 29 dias e taxa de custódia da B3 de 0,20% ao ano cobrada no resgate/vencimento.',
    safetyPlain: 'Garantido 100% pelo Tesouro Nacional (Governo Federal).',
    bestFor: 'Metas de longo prazo (3 anos, 5 anos, 10 anos): faculdade dos filhos, casa própria ou aposentadoria.',
    rateLabel: 'Juros reais acima da inflação (IPCA +)',
    rateUnit: '% a.a. acima da inflação',
    rateEditable: true,
    defaultCustomRate: 6.5,
    minCustomRate: 1,
    maxCustomRate: 12,
    stepCustomRate: 0.1,
    hasIof: true,
    hasIr: true,
    hasB3Custody: true,
    selicB3ExemptionLimit: 0,
    minCarenciaDays: 0,
  },
  {
    id: 'tesouro_prefixado',
    name: 'Tesouro Prefixado',
    shortName: 'Tesouro Prefixado',
    badge: 'Taxa Travada',
    tagline: 'Você já sabe hoje exatamente quanto vai receber no vencimento.',
    howItWorks:
      'Trava uma taxa fixa em % ao ano (ex.: 13,0% a.a.) do início até o vencimento, mesmo se a Selic cair depois.',
    whenCanWithdraw:
      'Pensado para ficar até a data de vencimento. Se vender antecipadamente, sofre oscilação de mercado (pode receber menos ou mais conforme as taxas do dia).',
    taxesPlain:
      'Imposto de Renda regressivo só sobre o lucro (22,5% a 15%), IOF antes de 30 dias e taxa de custódia B3 de 0,20% ao ano cobrada no resgate/vencimento.',
    safetyPlain: 'Garantido 100% pelo Tesouro Nacional (Governo Federal).',
    bestFor: 'Quem acredita que os juros vão cair e quer travar um ganho fixo para uma meta com data certa.',
    rateLabel: 'Taxa anual fixa travada',
    rateUnit: '% ao ano fixo',
    rateEditable: true,
    defaultCustomRate: 13.0,
    minCustomRate: 4,
    maxCustomRate: 25,
    stepCustomRate: 0.1,
    hasIof: true,
    hasIr: true,
    hasB3Custody: true,
    selicB3ExemptionLimit: 0,
    minCarenciaDays: 0,
  },
];

export function getProductGuide(productId: InvestmentProductId): InvestmentProductGuide {
  return (
    INVESTMENT_PRODUCT_GUIDES.find((g) => g.id === productId) ?? INVESTMENT_PRODUCT_GUIDES[0]
  );
}

export function getIofRate(days: number): number {
  const wholeDays = Math.max(0, Math.floor(days));
  if (wholeDays <= 0) return 0;
  if (wholeDays >= 30) return 0;
  return IOF_REGRESSIVE_TABLE[wholeDays] ?? 0;
}

export function getIrRate(days: number): number {
  const wholeDays = Math.max(1, Math.floor(days));
  if (wholeDays <= 180) return 0.225;
  if (wholeDays <= 360) return 0.2;
  if (wholeDays <= 720) return 0.175;
  return 0.15;
}

export function termToCalendarDays(value: number, unit: InvestmentTermUnit): number {
  const safe = Math.max(1, Math.round(value));
  if (unit === 'days') return safe;
  if (unit === 'months') return Math.round((safe * 365) / 12);
  return Math.round(safe * 365);
}

export function formatTermLabelBR(value: number, unit: InvestmentTermUnit): string {
  const safe = Math.max(1, Math.round(value));
  if (unit === 'days') return safe === 1 ? '1 dia' : `${safe} dias`;
  if (unit === 'months') return safe === 1 ? '1 mês' : `${safe} meses`;
  return safe === 1 ? '1 ano' : `${safe} anos`;
}

export interface InvestmentSimulationParams {
  productId: InvestmentProductId;
  initialAmount: number;
  monthlyContribution: number;
  termValue: number;
  termUnit: InvestmentTermUnit;
  customRate?: number | null;
  rates?: MarketRates;
}

export interface InvestmentSimulationResult {
  product: InvestmentProductGuide;
  totalDays: number;
  effectiveAnnualRate: number; // % a.a.
  totalInvested: number;
  grossBalance: number;
  grossProfit: number;
  iofAmount: number;
  irAmount: number;
  effectiveIrPercent: number;
  b3CustodyFee: number;
  totalTaxesAndFees: number;
  netProfit: number;
  netBalance: number;
  netReturnPercent: number;
  realNetBalance: number;
  realReturnPercent: number;
  carenciaWarning: string | null;
  dynamicTips: string[];
}

export function computeEffectiveAnnualRate(
  productId: InvestmentProductId,
  rates: MarketRates,
  customRate?: number | null
): number {
  const guide = getProductGuide(productId);
  const rateInput =
    typeof customRate === 'number' && Number.isFinite(customRate)
      ? customRate
      : guide.defaultCustomRate;

  switch (productId) {
    case 'poupanca': {
      const trMonthlyDec = Math.max(0, rates.trMonthly) / 100;
      if (rates.selic > 8.5) {
        const monthlyRate = 0.005 + trMonthlyDec;
        return (Math.pow(1 + monthlyRate, 12) - 1) * 100;
      }
      const annualBase = 0.7 * (Math.max(0, rates.selic) / 100);
      const annualTr = Math.pow(1 + trMonthlyDec, 12) - 1;
      return ((1 + annualBase) * (1 + annualTr) - 1) * 100;
    }
    case 'cdb':
    case 'lci_lca':
      return Math.max(0, rates.cdi) * (Math.max(0, rateInput) / 100);
    case 'tesouro_selic':
      return Math.max(0, rates.selic + rateInput);
    case 'tesouro_ipca': {
      const ipcaDec = Math.max(0, rates.ipca) / 100;
      const spreadDec = Math.max(0, rateInput) / 100;
      return ((1 + ipcaDec) * (1 + spreadDec) - 1) * 100;
    }
    case 'tesouro_prefixado':
      return Math.max(0, rateInput);
  }
}

export function simulateInvestment(
  params: InvestmentSimulationParams
): InvestmentSimulationResult {
  const rates = params.rates ?? DEFAULT_MARKET_RATES;
  const guide = getProductGuide(params.productId);
  const totalDays = termToCalendarDays(params.termValue, params.termUnit);
  const initialAmount = Math.max(0, Number(params.initialAmount) || 0);
  const monthlyContribution = Math.max(0, Number(params.monthlyContribution) || 0);
  const effectiveAnnualRate = computeEffectiveAnnualRate(
    params.productId,
    rates,
    params.customRate
  );
  const annualDec = effectiveAnnualRate / 100;
  const monthlyPoupançaRate = Math.pow(1 + annualDec, 1 / 12) - 1;

  // Cada depósito forma uma parcela com seu próprio prazo até o resgate (regra real do IR/IOF!)
  interface Tranche {
    principal: number;
    daysHeld: number;
  }
  const tranches: Tranche[] = [];
  if (initialAmount > 0 || monthlyContribution === 0) {
    tranches.push({ principal: initialAmount, daysHeld: totalDays });
  }

  if (monthlyContribution > 0) {
    const totalMonthSteps = Math.floor((totalDays * 12) / 365);
    for (let m = 1; m <= totalMonthSteps; m++) {
      const elapsedDays = Math.round((m * 365) / 12);
      const remainingDays = Math.max(0, totalDays - elapsedDays);
      if (remainingDays > 0) {
        tranches.push({ principal: monthlyContribution, daysHeld: remainingDays });
      }
    }
  }

  let totalInvested = 0;
  let grossProfit = 0;
  let iofAmount = 0;
  let irAmount = 0;
  let weightedIrNum = 0;
  let weightedIrDen = 0;

  for (const tranche of tranches) {
    if (tranche.principal <= 0) continue;
    totalInvested += tranche.principal;

    let trancheGrossProfit = 0;
    if (params.productId === 'poupanca') {
      // Poupança só rende em aniversários completos de ~30 dias
      const fullMonths = Math.floor(tranche.daysHeld / 30);
      trancheGrossProfit =
        fullMonths > 0
          ? tranche.principal * (Math.pow(1 + monthlyPoupançaRate, fullMonths) - 1)
          : 0;
    } else {
      trancheGrossProfit =
        tranche.principal * (Math.pow(1 + annualDec, tranche.daysHeld / 365) - 1);
    }

    const trancheIof = guide.hasIof
      ? trancheGrossProfit * getIofRate(tranche.daysHeld)
      : 0;
    const profitAfterIof = Math.max(0, trancheGrossProfit - trancheIof);
    const irRate = guide.hasIr ? getIrRate(tranche.daysHeld) : 0;
    const trancheIr = profitAfterIof * irRate;

    grossProfit += trancheGrossProfit;
    iofAmount += trancheIof;
    irAmount += trancheIr;
    if (guide.hasIr && profitAfterIof > 0) {
      weightedIrNum += profitAfterIof * irRate;
      weightedIrDen += profitAfterIof;
    }
  }

  const grossBalance = totalInvested + grossProfit;

  // Taxa de custódia da B3 (0,20% a.a.) sobre o saldo médio — isenta até R$ 10 mil no Tesouro Selic
  let b3CustodyFee = 0;
  if (guide.hasB3Custody && totalInvested > 0) {
    const avgBalance = (totalInvested + grossBalance) / 2;
    const taxableBalance =
      guide.selicB3ExemptionLimit > 0
        ? Math.max(0, avgBalance - guide.selicB3ExemptionLimit)
        : avgBalance;
    b3CustodyFee = taxableBalance * 0.002 * (totalDays / 365);
  }

  const totalTaxesAndFees = Math.min(grossProfit, iofAmount + irAmount + b3CustodyFee);
  const netProfit = Math.max(0, grossProfit - totalTaxesAndFees);
  const netBalance = totalInvested + netProfit;
  const netReturnPercent = totalInvested > 0 ? (netProfit / totalInvested) * 100 : 0;
  const effectiveIrPercent =
    weightedIrDen > 0 ? (weightedIrNum / weightedIrDen) * 100 : 0;

  // Poder de compra real descontando a inflação estimada (IPCA)
  const inflationFactor = Math.pow(1 + Math.max(0, rates.ipca) / 100, totalDays / 365);
  const realNetBalance = inflationFactor > 0 ? netBalance / inflationFactor : netBalance;
  const realReturnPercent =
    totalInvested > 0 ? ((realNetBalance - totalInvested) / totalInvested) * 100 : 0;

  // Avisos e carência legal
  let carenciaWarning: string | null = null;
  if (params.productId === 'lci_lca' && totalDays < 180) {
    carenciaWarning =
      'Atenção à regra do CMN (Resolução nº 5.215): LCI e LCA possuem carência mínima de 6 meses (180 dias). Você não conseguirá sacar antes desse prazo.';
  } else if (params.productId === 'poupanca' && totalDays < 30) {
    carenciaWarning =
      'Atenção: a Poupança só paga rendimento quando completa 1 mês (aniversário de 30 dias). Antes de 30 dias o lucro é R$ 0,00.';
  }

  const dynamicTips: string[] = [];
  if (guide.hasIof && totalDays < 30) {
    dynamicTips.push(
      `Com ${totalDays} dia(s), incide IOF regressivo (${Math.round(
        getIofRate(totalDays) * 100
      )}% sobre o lucro). Se puder esperar completar 30 dias, o IOF zera!`
    );
  }
  if (params.productId === 'tesouro_selic') {
    if (grossBalance <= 10000) {
      dynamicTips.push(
        'Boa notícia: até R$ 10.000,00 aplicados no Tesouro Selic você tem isenção total da taxa de 0,20% da B3!'
      );
    } else {
      dynamicTips.push(
        'No Tesouro Selic, os primeiros R$ 10.000,00 são isentos da taxa da B3 — a cobrança de 0,20% a.a. vale só para o valor que ultrapassar R$ 10 mil.'
      );
    }
  }
  if (
    (params.productId === 'tesouro_ipca' || params.productId === 'tesouro_prefixado') &&
    totalDays < 730
  ) {
    dynamicTips.push(
      'Tesouro IPCA+ e Prefixado oscilam se resgatados antes do vencimento (marcação a mercado). Para prazos curtos abaixo de 2 anos, prefira CDB com liquidez diária ou Tesouro Selic.'
    );
  }
  if (guide.hasIr && totalDays <= 720) {
    dynamicTips.push(
      `Neste prazo o Imposto de Renda está em ${effectiveIrPercent.toFixed(
        1
      ).replace('.', ',')}% sobre o lucro. Acima de 2 anos (721 dias) ele cai para a menor faixa: 15%.`
    );
  }
  if (params.productId === 'poupanca' && totalDays >= 30) {
    dynamicTips.push(
      'Na Poupança você não paga imposto, mas ela costuma render bem menos do que CDB 100% CDI ou Tesouro Selic. Veja a aba Comparar!'
    );
  }
  if (params.productId === 'lci_lca') {
    dynamicTips.push(
      'LCI e LCA são 100% isentas de Imposto de Renda para Pessoa Física — todo o rendimento calculado já vai limpo para o seu bolso.'
    );
  }

  return {
    product: guide,
    totalDays,
    effectiveAnnualRate,
    totalInvested: roundMoney(totalInvested),
    grossBalance: roundMoney(grossBalance),
    grossProfit: roundMoney(grossProfit),
    iofAmount: roundMoney(iofAmount),
    irAmount: roundMoney(irAmount),
    effectiveIrPercent,
    b3CustodyFee: roundMoney(b3CustodyFee),
    totalTaxesAndFees: roundMoney(totalTaxesAndFees),
    netProfit: roundMoney(netProfit),
    netBalance: roundMoney(netBalance),
    netReturnPercent,
    realNetBalance: roundMoney(realNetBalance),
    realReturnPercent,
    carenciaWarning,
    dynamicTips,
  };
}

export interface ComparedInvestmentItem extends InvestmentSimulationResult {
  extraVsPoupanca: number;
  isBestOption: boolean;
}

export function compareAllInvestments(params: {
  initialAmount: number;
  monthlyContribution: number;
  termValue: number;
  termUnit: InvestmentTermUnit;
  rates?: MarketRates;
}): ComparedInvestmentItem[] {
  const results = INVESTMENT_PRODUCT_GUIDES.map((guide) =>
    simulateInvestment({
      productId: guide.id,
      initialAmount: params.initialAmount,
      monthlyContribution: params.monthlyContribution,
      termValue: params.termValue,
      termUnit: params.termUnit,
      customRate: guide.defaultCustomRate,
      rates: params.rates,
    })
  );

  const poupancaNet =
    results.find((r) => r.product.id === 'poupanca')?.netBalance ?? 0;

  const sorted = [...results].sort((a, b) => b.netBalance - a.netBalance);
  const bestNet = sorted[0]?.netBalance ?? 0;

  return sorted.map((item) => ({
    ...item,
    extraVsPoupanca: roundMoney(item.netBalance - poupancaNet),
    isBestOption: item.netBalance >= bestNet - 0.01 && item.netProfit > 0,
  }));
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
