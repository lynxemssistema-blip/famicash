import { isOpeningBalanceTransaction } from './finance';
import { parseCurrencyInput } from './format';
import type {
  BankAccount,
  BankAccountType,
  Category,
  StatementFileFormat,
  TransactionType,
  TransactionWithRelations,
} from '../types/database';

export const BANK_PRESETS = [
  'Detectar automático',
  'Nubank',
  'C6 Bank',
  'Itaú',
  'Banco do Brasil',
  'Inter',
  'Bradesco',
  'Santander',
  'Caixa',
  'Outro banco',
] as const;

export interface ParsedStatementEntry {
  tempId: string;
  transaction_date: string; // YYYY-MM-DD
  description: string;
  amount: number; // positive
  type: TransactionType;
  category_id: string;
  external_id: string;
  counterparty_name?: string;
  counterparty_document?: string;
  counterparty_bank?: string;
  payment_method?: string;
  statement_details?: string;
}

export interface ParsedBankStatement {
  bankName: string;
  accountType: BankAccountType;
  accountNumber: string;
  branch: string;
  fileName: string;
  fileFormat: StatementFileFormat;
  periodStart: string | null;
  periodEnd: string | null;
  openingBalance: number | null;
  closingBalance: number | null;
  totalIncome: number;
  totalExpense: number;
  entries: ParsedStatementEntry[];
  warning?: string;
}

export type ReconciliationItemStatus = 'new' | 'matched' | 'duplicate';

export interface ReconciliationRow {
  entry: ParsedStatementEntry;
  status: ReconciliationItemStatus;
  selected: boolean;
  matchedTransaction?: TransactionWithRelations | null;
  daysDiff?: number;
}

export interface ReconciliationSummary {
  statementIncome: number;
  statementExpense: number;
  statementNet: number;
  appIncomeAfter: number;
  appExpenseAfter: number;
  appNetAfter: number;
  incomeDiff: number;
  expenseDiff: number;
  netDiff: number;
  openingBalance: number | null;
  closingBalance: number | null;
  projectedClosingBalance: number | null;
  newCount: number;
  matchedCount: number;
  duplicateCount: number;
  unmatchedExistingCount: number;
  selectedNewCount: number;
  selectedMatchedCount: number;
}

const OFX_BANK_CODE_MAP: Record<string, string> = {
  '001': 'Banco do Brasil',
  '033': 'Santander',
  '077': 'Inter',
  '104': 'Caixa',
  '237': 'Bradesco',
  '260': 'Nubank',
  '336': 'C6 Bank',
  '341': 'Itaú',
};

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function normalizeText(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function isSummaryBalanceLine(descNorm: string): 'opening' | 'closing' | 'ignore' | null {
  if (!descNorm) return null;
  if (/(?:saldo anterior|saldo inicial|saldo do mes anterior|saldo transportado)/.test(descNorm)) {
    return 'opening';
  }
  if (
    /^(?:total(?:\s+de)?\s+(?:entradas|saidas|creditos|debitos|geral|do\s+periodo|fatura)|subtotal|limite\b|cheque\s+especial|saldo\s*\+\s*limite|saldo\s+bloqueado)/.test(
      descNorm
    )
  ) {
    return 'ignore';
  }
  if (
    /^(?:saldo|s\s+a\s+l\s+d\s+o|saldo\s+do\s+dia|saldo\s+final|saldo\s+disponivel|saldo\s+em\s+conta|saldo\s+atual|saldo\s+total|saldo\s+parcial)\b/.test(
      descNorm
    )
  ) {
    return 'closing';
  }
  return null;
}

const EXPLICIT_DEBIT_TRNTYPES = new Set([
  'DEBIT',
  'PAYMENT',
  'POS',
  'ATM',
  'FEE',
  'SRVCHG',
  'CHECK',
  'CASH',
]);

const EXPLICIT_CREDIT_TRNTYPES = new Set(['CREDIT', 'DEP', 'INT', 'DIV', 'DIRECTDEP']);

function looksLikeOutflowDescription(descNorm: string): boolean {
  const hasOutflow =
    /\b(?:pix enviado|transferencia enviada|transf\.?\s*enviada|pagamento|pagto|compra|boleto|saque|tarifa|iof|juros|anuidade|debito)\b/.test(
      descNorm
    );
  const hasInflow =
    /\b(?:recebid[oa]|estorno|devoluc|salario|rendimento|deposito|reembolso|cashback|resgate|credito)\b/.test(
      descNorm
    );
  return hasOutflow && !hasInflow;
}

export interface ExtractedStatementDetails {
  counterpartyName?: string;
  counterpartyDocument?: string;
  counterpartyBank?: string;
  paymentMethod?: string;
  statementDetails?: string;
}

const KNOWN_COUNTERPARTY_BANKS: Array<{ test: RegExp; label: string }> = [
  { test: /\b(?:nu\s+pagamentos|nubank|bco\s*260|260\s*-)\b/i, label: 'Nubank' },
  { test: /\b(?:itau(?:\s+unibanco)?|iti\b|bco\s*341|341\s*-)\b/i, label: 'Itaú' },
  { test: /\b(?:banco\s+do\s+brasil|bb\s+s\.?a\.?|bco\s*001|001\s*-)\b/i, label: 'Banco do Brasil' },
  { test: /\b(?:banco\s+inter|inter\s+s\.?a\.?|inter\s+pagamentos|bco\s*077|077\s*-)\b/i, label: 'Inter' },
  { test: /\b(?:bradesco|bco\s*237|237\s*-)\b/i, label: 'Bradesco' },
  { test: /\b(?:santander|bco\s*033|033\s*-)\b/i, label: 'Santander' },
  { test: /\b(?:caixa\s+economica|cef\b|caixa\s+tem|bco\s*104|104\s*-)\b/i, label: 'Caixa' },
  { test: /\b(?:c6\s*bank|banco\s*c6|bco\s*336|336\s*-)\b/i, label: 'C6 Bank' },
  { test: /\b(?:mercado\s*pago|mercadopago|bco\s*323|323\s*-)\b/i, label: 'Mercado Pago' },
  { test: /\b(?:pagbank|pagseguro|bco\s*290|290\s*-)\b/i, label: 'PagBank' },
  { test: /\b(?:picpay|bco\s*380|380\s*-)\b/i, label: 'PicPay' },
  { test: /\b(?:sicredi|bco\s*748|748\s*-)\b/i, label: 'Sicredi' },
  { test: /\b(?:sicoob|bco\s*756|756\s*-)\b/i, label: 'Sicoob' },
  { test: /\b(?:btg\s*pactual|bco\s*208|208\s*-)\b/i, label: 'BTG Pactual' },
  { test: /\b(?:xp\s+invest|banco\s+xp|bco\s*102|bco\s*348)\b/i, label: 'XP' },
  { test: /\b(?:stone|ton\b|bco\s*197)\b/i, label: 'Stone' },
  { test: /\b(?:banco\s+original|bco\s*212)\b/i, label: 'Banco Original' },
  { test: /\b(?:neon|bco\s*536|bco\s*655)\b/i, label: 'Neon' },
  { test: /\b(?:safra|bco\s*422)\b/i, label: 'Safra' },
];

const CPF_CNPJ_PATTERN =
  /(?:[•*●xX]{2,3}\.\d{3}\.\d{3}-[•*●xX\d]{2}|\d{3}\.\d{3}\.\d{3}-\d{2}|[•*●xX]{2}\.\d{3}\.\d{3}\/\d{4}-[•*●xX\d]{2}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/;

function detectPaymentMethodFromText(rawText: string): string | undefined {
  const n = normalizeText(rawText);
  if (!n) return undefined;
  if (/\bpix\b/.test(n)) return 'Pix';
  if (/\bted\b/.test(n)) return 'TED';
  if (/\bdoc\b/.test(n)) return 'DOC';
  if (/\bboleto\b|\btitulo bancario\b|\bpagto.*titulo\b|\bcodigo de barras\b/.test(n)) {
    return 'Boleto';
  }
  if (/\bdebito\b|\bcompra no debito\b|\bcompra cartao\b/.test(n)) return 'Cartão de Débito';
  if (/\bcredito\b|\bfatura\b|\bparcela\b/.test(n)) return 'Cartão de Crédito';
  if (/\bdebito automatico\b|\bdeb\.?\s*aut\b/.test(n)) return 'Débito Automático';
  if (/\bsaque\b|\b24h\b/.test(n)) return 'Saque';
  if (/\brendimento\b|\bdividendos?\b|\bjcp\b|\bresgate\b/.test(n)) return 'Rendimento';
  if (/\btarifa\b|\biof\b|\bjuros\b|\banuidade\b/.test(n)) return 'Tarifa / Encargo';
  if (/\btransferencia\b|\btransf\b/.test(n)) return 'Transferência';
  return undefined;
}

function detectCounterpartyBankFromText(rawText: string): string | undefined {
  const normText = normalizeText(rawText);
  for (const b of KNOWN_COUNTERPARTY_BANKS) {
    if (b.test.test(normText)) return b.label;
  }
  const bcoMatch = /\b(?:BCO|BANCO)\s+([A-ZÀ-ÿ0-9\s.&]{2,28}?)(?:\s*\(\d{3,4}\)|\s+AG\b|\s+CC\b|$)/i.exec(
    rawText
  );
  if (bcoMatch) {
    return normalizeBankName(bcoMatch[1].trim());
  }
  return undefined;
}

function isNonNameSegment(segment: string): boolean {
  const clean = segment.trim();
  if (!clean || clean.length < 2) return true;
  if (CPF_CNPJ_PATTERN.test(clean)) return true;
  if (/^\d{1,2}\/\d{1,2}(?:\/\d{2,4})?(?:\s+\d{1,2}:\d{2})?$/.test(clean)) return true;
  if (/^\(?\s*\d{3,5}\s*\)?$/.test(clean)) return true;
  if (/^(?:ag(?:encia)?|cc|conta|banco|bco|instituicao)\b[\s:.\-0-9xX/]*$/i.test(clean)) return true;
  if (/^\d[\d\s./-]{3,}$/.test(clean)) return true;
  const n = normalizeText(clean);
  if (
    /^(?:transferencia\s+(?:enviada|recebida)(?:\s+pelo\s+pix)?|pix\s+(?:enviado|recebido|transf)|ted\s+(?:enviada|recebida)|doc\s+(?:enviado|recebido)|pagamento(?:\s+(?:de\s+)?(?:boleto|fatura|efetuado))?|compra\s+(?:no\s+)?(?:debito|credito)|debito\s+automatico|valor\s+adicionado\s+na\s+conta|aplicacao\s+rdb|resgate\s+rdb)$/.test(
      n
    )
  ) {
    return true;
  }
  if (KNOWN_COUNTERPARTY_BANKS.some((b) => b.test.test(n)) && clean.split(/\s+/).length <= 5) {
    return true;
  }
  return false;
}

function cleanCounterpartyCandidate(raw: string): string {
  let clean = raw.replace(/\s+/g, ' ').trim();
  clean = clean.replace(/^\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s*(?:\d{1,2}:\d{2}(?::\d{2})?)?\s*/i, '');
  clean = clean.replace(
    /^(?:pix\s+(?:enviado|recebido|transferencia)|transferencia\s+(?:enviada|recebida)(?:\s+pelo\s+pix)?|ted\s+(?:enviada|recebida)|doc\s+(?:enviado|recebido)|pagamento(?:\s+de\s+boleto)?|pagto|compra\s+no\s+debito|debito\s+automatico)\s*(?:[-–—:|]|para|de|a)\s+/i,
    ''
  );
  clean = clean.replace(/^(?:de|para)\s+/i, '');
  clean = clean.replace(/\s+(?:cpf|cnpj|ag(?:encia)?|cc|conta|bco|banco)\b.*$/i, '');
  clean = clean.replace(CPF_CNPJ_PATTERN, '').replace(/[-–—:|]+\s*$/, '').trim();
  return clean.slice(0, 90);
}

export function extractStatementEntryDetails(params: {
  rawText: string;
  type: TransactionType;
  explicitCounterparty?: string;
  explicitDocument?: string;
  explicitBank?: string;
  explicitMethod?: string;
  extraNotes?: string[];
}): ExtractedStatementDetails {
  const combinedRaw = [
    params.rawText,
    params.explicitCounterparty,
    params.explicitDocument,
    params.explicitBank,
    params.explicitMethod,
    ...(params.extraNotes ?? []),
  ]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(' • ')
    .replace(/\s+/g, ' ')
    .trim();

  const docMatch = CPF_CNPJ_PATTERN.exec(
    [params.explicitDocument, params.rawText, ...(params.extraNotes ?? [])].filter(Boolean).join(' ')
  );
  const counterpartyDocument =
    params.explicitDocument?.trim() || (docMatch ? docMatch[0].trim() : undefined);

  const paymentMethod =
    params.explicitMethod?.trim() || detectPaymentMethodFromText(combinedRaw);

  const counterpartyBank =
    (params.explicitBank?.trim() ? normalizeBankName(params.explicitBank.trim()) : undefined) ||
    detectCounterpartyBankFromText(
      [params.rawText, ...(params.extraNotes ?? [])].filter(Boolean).join(' ')
    );

  let counterpartyName = params.explicitCounterparty?.replace(/\s+/g, ' ').trim();
  if (counterpartyName && isNonNameSegment(counterpartyName)) {
    counterpartyName = undefined;
  }

  if (!counterpartyName && params.rawText.trim()) {
    const segments = params.rawText
      .split(/\s+[-–—|•]\s+|\s*-\s+/)
      .map((s) => cleanCounterpartyCandidate(s))
      .filter((s) => !isNonNameSegment(s));

    if (segments.length > 0) {
      counterpartyName = segments[0];
    } else {
      const prefixExtracted = cleanCounterpartyCandidate(params.rawText);
      if (
        prefixExtracted &&
        normalizeText(prefixExtracted) !== normalizeText(params.rawText) &&
        !isNonNameSegment(prefixExtracted)
      ) {
        counterpartyName = prefixExtracted;
      }
    }
  }

  const statementDetails = combinedRaw ? combinedRaw.slice(0, 400) : undefined;

  return {
    counterpartyName: counterpartyName || undefined,
    counterpartyDocument: counterpartyDocument || undefined,
    counterpartyBank: counterpartyBank || undefined,
    paymentMethod: paymentMethod || undefined,
    statementDetails,
  };
}

export function enrichStatementDescription(
  baseDescription: string,
  counterpartyName?: string,
  maxLen = 140
): string {
  const cleanBase = baseDescription.replace(/\s+/g, ' ').trim();
  const cleanParty = counterpartyName?.replace(/\s+/g, ' ').trim() ?? '';
  if (
    cleanParty &&
    cleanParty.length >= 2 &&
    !normalizeText(cleanBase).includes(normalizeText(cleanParty))
  ) {
    return `${cleanBase} — ${cleanParty}`.slice(0, maxLen);
  }
  return cleanBase.slice(0, maxLen);
}

export function normalizeAccountDigits(value: string): string {
  return value.replace(/[^0-9a-z]/gi, '').replace(/^0+(?=\d)/, '').toLowerCase();
}

export function normalizeBankName(raw: string): string {
  const clean = raw.trim();
  const n = normalizeText(clean);
  if (!n) return 'Banco';
  if (n.includes('nubank') || n.includes('nu pagamentos') || n === '260') return 'Nubank';
  if (n.includes('c6') || n === '336') return 'C6 Bank';
  if (n.includes('itau') || n.includes('iti ') || n === '341') return 'Itaú';
  if (n.includes('banco do brasil') || n === 'bb' || n === '001') return 'Banco do Brasil';
  if (n.includes('bradesco') || n === '237') return 'Bradesco';
  if (n.includes('santander') || n === '033') return 'Santander';
  if (n.includes('inter') || n === '077') return 'Inter';
  if (n.includes('caixa') || n === '104') return 'Caixa';
  if (n === 'xp' || n.includes('xp invest') || n === '102') return 'XP';
  if (n.includes('btg') || n === '208') return 'BTG Pactual';
  if (n.includes('sicredi') || n === '748') return 'Sicredi';
  if (n.includes('sicoob') || n === '756') return 'Sicoob';
  if (n.includes('mercado pago') || n.includes('mercadopago') || n === '323') return 'Mercado Pago';
  if (n.includes('pagbank') || n.includes('pagseguro') || n === '290') return 'PagBank';
  return clean.slice(0, 40);
}

export function decodeStatementBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return text.replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes).replace(/^\uFEFF/, '');
  }
}

export function deterministicExternalId(
  bankName: string,
  date: string,
  type: TransactionType,
  amount: number,
  description: string,
  occurrence = 0
): string {
  const base = `${normalizeBankName(bankName)}|${date}|${type}|${amount.toFixed(2)}|${normalizeText(description).slice(0, 50)}|${occurrence}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < base.length; i++) {
    const ch = base.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `stmt_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function buildTransactionFingerprint(
  date: string,
  type: TransactionType,
  amount: number,
  description: string
): string {
  const iso = date.slice(0, 10);
  const rounded = (Math.round(Math.abs(amount) * 100) / 100).toFixed(2);
  return `${iso}|${type}|${rounded}|${normalizeText(description)}`;
}

export function suggestCategoryForDescription(
  description: string,
  type: TransactionType,
  categories: Category[]
): string {
  const desc = normalizeText(description);
  const ofType = categories.filter((c) => c.type === type);
  if (ofType.length === 0) return categories[0]?.id ?? '';

  const findCat = (...keywords: string[]) =>
    ofType.find((c) => {
      const cname = normalizeText(c.name);
      return keywords.some((k) => cname.includes(k));
    })?.id;

  if (type === 'income') {
    if (/salario|folha|holerite|pro-labore|vencimento|remuneracao|13o/.test(desc)) {
      return findCat('salario') ?? ofType[0].id;
    }
    if (/rendimento|dividendo|juros|jcp|cdb|tesouro|selic|fii|resgate/.test(desc)) {
      return findCat('invest') ?? ofType[0].id;
    }
    if (/freelance|servico|honorario|comissao|pix recebido/.test(desc)) {
      return findCat('freelance') ?? findCat('outras') ?? ofType[0].id;
    }
    if (/bonus|premio|presente|cashback|estorno|reembolso/.test(desc)) {
      return findCat('presente', 'bonus') ?? findCat('outras') ?? ofType[0].id;
    }
    return findCat('outras') ?? ofType[0].id;
  }

  if (/cemig|copasa|sabesp|enel|light|cemar|celesc|energia|agua|luz|internet|vivo|claro|tim|oi|fibra|iptu|prefeitura|darf|das|imposto|telefone|gas encanado|boleto/.test(desc)) {
    return findCat('contas fixas', 'contas') ?? ofType[0].id;
  }
  if (/supermercado|mercado|atacad|carrefour|extra|assai|bh|epa|mart minas|sam.?s|hortifruti|acougue|sacolao|verdemar|pao de acucar/.test(desc)) {
    return findCat('supermercado') ?? findCat('alimenta') ?? ofType[0].id;
  }
  if (/ifood|restaurante|padaria|lanche|pizza|burger|mcdonald|cafe|bar |churrasc|almoco|jantar|acai|sorvete|rappi/.test(desc)) {
    return findCat('alimenta') ?? ofType[0].id;
  }
  if (/uber|99|posto|combustivel|gasolina|etanol|diesel|ipiranga|shell|petrobras|estacionamento|pedagio|sem parar|onibus|metro|bilhete|ipva|detran|oficina|mecanica/.test(desc)) {
    return findCat('transporte') ?? ofType[0].id;
  }
  if (/drogaria|farmacia|drogasil|raia|pague menos|araujo|unimed|hapvida|amil|medico|clinica|hospital|exame|laboratorio|odonto|dentista|saude|plano de saude/.test(desc)) {
    return findCat('saude') ?? ofType[0].id;
  }
  if (/aluguel|condominio|financiamento|imobiliaria|caixa hab|leroy|telhanorte|eletrica|hidraulica|moveis|moradia/.test(desc)) {
    return findCat('moradia') ?? ofType[0].id;
  }
  if (/escola|faculdade|universidade|curso|udemy|alura|livraria|mensalidade|papelaria|educacao/.test(desc)) {
    return findCat('educa') ?? ofType[0].id;
  }
  if (/netflix|spotify|amazon prime|disney|cinema|ingresso|steam|playstation|xbox|viagem|hotel|airbnb|lazer|show/.test(desc)) {
    return findCat('lazer') ?? ofType[0].id;
  }
  if (/renner|cea|c&a|riachuelo|zara|shein|nike|adidas|calcado|vestuario|roupa|shopping/.test(desc)) {
    return findCat('vestuario') ?? ofType[0].id;
  }
  return findCat('outros') ?? ofType[0].id;
}

function parseIsoFromAnyDate(raw: string): string | null {
  const cleaned = raw.trim().replace(/['"]/g, '');
  if (!cleaned) return null;

  // YYYYMMDD or YYYYMMDDHHMMSS (OFX)
  const ofxMatch = /^(\d{4})(\d{2})(\d{2})/.exec(cleaned);
  if (ofxMatch) {
    const [, y, m, d] = ofxMatch;
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(cleaned);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY
  const brMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/.exec(cleaned);
  if (brMatch) {
    const d = brMatch[1].padStart(2, '0');
    const m = brMatch[2].padStart(2, '0');
    let y = brMatch[3];
    if (y.length === 2) {
      y = Number(y) >= 70 ? `19${y}` : `20${y}`;
    }
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }

  return null;
}

function parseSignedAmount(raw: string): number | null {
  if (!raw) return null;
  let s = raw.trim().replace(/\s+/g, '');
  if (!s || s === '-' || s === '--') return null;

  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith('-') || /-$/.test(s) || /d$/i.test(s)) {
    negative = true;
  } else if (s.startsWith('+') || /\+$/.test(s) || /c$/i.test(s)) {
    negative = false;
  }
  s = s.replace(/[R$+\-dcDC()]/g, '');
  const absVal = parseCurrencyInput(s);
  if (absVal === 0 && !/0/.test(s)) return null;
  return negative ? -absVal : absVal;
}

function readOfxTag(block: string, tag: string): string {
  const xmlRegex = new RegExp(`<${tag}>\\s*([^<\\r\\n]+?)\\s*</${tag}>`, 'i');
  const mXml = xmlRegex.exec(block);
  if (mXml) return mXml[1].trim();

  const sgmlRegex = new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i');
  const mSgml = sgmlRegex.exec(block);
  return mSgml ? mSgml[1].trim() : '';
}

function finalizeAccountNumber(rawAcct: string, accountType: BankAccountType): string {
  const cleaned = rawAcct.trim().replace(/^0+(?=\d{4,})/, '');
  if (!cleaned) return '';
  const digitsOnly = cleaned.replace(/\D/g, '');
  if (accountType === 'credit_card' && digitsOnly.length >= 12) {
    return digitsOnly.slice(-4);
  }
  return cleaned.slice(0, 32);
}

export function parseOfxStatement(
  text: string,
  bankHint: string,
  categories: Category[],
  fileName = 'extrato.ofx'
): ParsedBankStatement {
  const isCreditCard = /<CCSTMTRS>|<CCACCTFROM>|<CREDITCARDMSGSRSV1>/i.test(text);
  const rawAcctType = readOfxTag(text, 'ACCTTYPE').toUpperCase();
  const accountType: BankAccountType = isCreditCard
    ? 'credit_card'
    : rawAcctType.includes('SAVINGS') || rawAcctType.includes('POUP')
    ? 'savings'
    : 'checking';

  const bankId = readOfxTag(text, 'BANKID').replace(/\D/g, '').padStart(3, '0').slice(-3);
  const org = readOfxTag(text, 'ORG');
  const detectedFromCode = OFX_BANK_CODE_MAP[bankId] ?? '';
  const detectedBank =
    detectedFromCode ||
    (org ? normalizeBankName(org) : '') ||
    (bankHint !== 'Detectar automático' ? bankHint : 'Banco');

  const rawAcctId = readOfxTag(text, 'ACCTID');
  const accountNumber = finalizeAccountNumber(rawAcctId, accountType);
  const branch = readOfxTag(text, 'BRANCHID').trim().slice(0, 20);

  const ledgerAmt = parseSignedAmount(readOfxTag(text, 'BALAMT'));
  const dtStart = parseIsoFromAnyDate(readOfxTag(text, 'DTSTART'));
  const dtEnd = parseIsoFromAnyDate(readOfxTag(text, 'DTEND'));

  const trnMatches = text.match(/<STMTTRN>[\s\S]*?(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>|$)/gi) ?? [];
  const entries: ParsedStatementEntry[] = [];
  const dupCountMap = new Map<string, number>();
  const usedExternalIds = new Set<string>();

  let totalIncome = 0;
  let totalExpense = 0;
  let ofxOpeningBalance: number | null = null;
  let minDate = '';
  let maxDate = '';

  for (let i = 0; i < trnMatches.length; i++) {
    const block = trnMatches[i];
    const dt = parseIsoFromAnyDate(readOfxTag(block, 'DTPOSTED'));
    const signedAmt = parseSignedAmount(readOfxTag(block, 'TRNAMT'));
    if (!dt || signedAmt === null || signedAmt === 0) continue;

    const trnTypeRaw = readOfxTag(block, 'TRNTYPE').toUpperCase();
    const memo = readOfxTag(block, 'MEMO');
    const name = readOfxTag(block, 'NAME');
    const payeeBlock = /<PAYEE>([\s\S]*?)<\/PAYEE>/i.exec(block)?.[1] ?? '';
    const payeeName = payeeBlock ? readOfxTag(payeeBlock, 'NAME') : '';
    const refNum = readOfxTag(block, 'REFNUM') || readOfxTag(block, 'CHECKNUM');
    const fitId = readOfxTag(block, 'FITID');

    let rawDesc = (memo || name || 'Movimentação bancária').replace(/\s+/g, ' ').trim();
    if (name && memo && !normalizeText(memo).includes(normalizeText(name))) {
      rawDesc = `${name} - ${memo}`;
    }

    const rawDescNorm = normalizeText(rawDesc);
    const summaryKind = isSummaryBalanceLine(rawDescNorm);
    if (summaryKind === 'opening' && ofxOpeningBalance === null) {
      ofxOpeningBalance = round2(signedAmt);
    }
    if (summaryKind !== null) continue;

    // Normaliza saída vs entrada respeitando sinal negativo e TRNTYPE explícito (evita DEBIT positivo virar income)
    const type: TransactionType =
      signedAmt < 0
        ? 'expense'
        : EXPLICIT_DEBIT_TRNTYPES.has(trnTypeRaw)
        ? 'expense'
        : EXPLICIT_CREDIT_TRNTYPES.has(trnTypeRaw)
        ? 'income'
        : looksLikeOutflowDescription(rawDescNorm)
        ? 'expense'
        : 'income';

    const extracted = extractStatementEntryDetails({
      rawText: rawDesc,
      type,
      explicitCounterparty: payeeName || undefined,
      explicitMethod: isCreditCard
        ? 'Cartão de Crédito'
        : trnTypeRaw === 'CHECK'
        ? 'Cheque'
        : undefined,
      extraNotes: refNum ? [`Ref: ${refNum}`] : [],
    });

    const description = enrichStatementDescription(rawDesc, extracted.counterpartyName, 140);

    const amount = round2(Math.abs(signedAmt));
    if (isCreditCard && type === 'income' && /pagamento recebido|pagamento fatura|pagto fatura/i.test(description)) {
      continue;
    }

    if (type === 'income') totalIncome = round2(totalIncome + amount);
    else totalExpense = round2(totalExpense + amount);

    if (!minDate || dt < minDate) minDate = dt;
    if (!maxDate || dt > maxDate) maxDate = dt;

    const baseKey = `${dt}|${type}|${amount}|${description}`;
    const occ = dupCountMap.get(baseKey) ?? 0;
    dupCountMap.set(baseKey, occ + 1);

    let externalId = fitId
      ? `ofx_${normalizeText(normalizeBankName(detectedBank)).replace(/\s+/g, '_')}_${fitId}`
      : deterministicExternalId(detectedBank, dt, type, amount, description, occ);
    if (usedExternalIds.has(externalId)) {
      let dupSuffix = 1;
      while (usedExternalIds.has(`${externalId}_dup${dupSuffix}`)) {
        dupSuffix++;
      }
      externalId = `${externalId}_dup${dupSuffix}`;
    }
    usedExternalIds.add(externalId);

    const catSearchText = [description, extracted.counterpartyName, extracted.statementDetails]
      .filter(Boolean)
      .join(' ');

    entries.push({
      tempId: `entry-${i}-${externalId}`,
      transaction_date: dt,
      description,
      amount,
      type,
      category_id: suggestCategoryForDescription(catSearchText, type, categories),
      external_id: externalId,
      counterparty_name: extracted.counterpartyName,
      counterparty_document: extracted.counterpartyDocument,
      counterparty_bank: extracted.counterpartyBank,
      payment_method: extracted.paymentMethod,
      statement_details: extracted.statementDetails,
    });
  }

  const closingBalance = ledgerAmt !== null ? round2(isCreditCard ? Math.abs(ledgerAmt) : ledgerAmt) : null;
  const openingBalance = !isCreditCard
    ? ofxOpeningBalance ??
      (closingBalance !== null ? round2(closingBalance - (totalIncome - totalExpense)) : null)
    : null;

  return {
    bankName: detectedBank,
    accountType,
    accountNumber,
    branch,
    fileName,
    fileFormat: 'ofx',
    periodStart: dtStart ?? (minDate || null),
    periodEnd: dtEnd ?? (maxDate || null),
    openingBalance,
    closingBalance,
    totalIncome,
    totalExpense,
    entries,
  };
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

function detectCsvDelimiter(lines: string[]): string {
  const sample = lines.slice(0, 12).join('\n');
  const semis = (sample.match(/;/g) ?? []).length;
  const commas = (sample.match(/,/g) ?? []).length;
  const tabs = (sample.match(/\t/g) ?? []).length;
  if (semis >= commas && semis >= tabs) return ';';
  if (tabs > commas && tabs > semis) return '\t';
  return ',';
}

export function parseCsvStatement(
  text: string,
  bankHint: string,
  categories: Category[],
  fileName = 'extrato.csv'
): ParsedBankStatement {
  const rawLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (rawLines.length < 2) {
    throw new Error('Arquivo CSV vazio ou sem linhas suficientes para importar.');
  }

  const delimiter = detectCsvDelimiter(rawLines);
  const preambleText = rawLines.slice(0, 10).join('\n');
  const preambleNorm = normalizeText(preambleText);
  const fileNorm = normalizeText(fileName);

  // Extract branch / account / card number from preamble lines if present
  let branch = '';
  let accountNumber = '';

  const branchMatch = /ag[eê]ncia[^0-9]*(\d{3,5}(?:-[0-9xX])?)/i.exec(preambleText);
  if (branchMatch) branch = branchMatch[1];

  const cardMatch = /(?:cart[aã]o\s*final|final\s*(?:do\s*cart[aã]o)?)[^0-9]*(\d{4})/i.exec(preambleText);
  if (cardMatch) accountNumber = cardMatch[1];

  if (!accountNumber) {
    const acctMatch = /conta(?:\s*(?:corrente|digital|poupan[çc]a))?[^0-9]*(\d{4,12}(?:-[0-9xX])?)/i.exec(preambleText);
    if (acctMatch) accountNumber = acctMatch[1];
  }

  // Locate header line
  let headerIdx = -1;
  let headersNorm: string[] = [];
  for (let i = 0; i < Math.min(rawLines.length, 25); i++) {
    const cols = splitCsvLine(rawLines[i], delimiter).map(normalizeText);
    const hasDate = cols.some((c) => c === 'data' || c === 'date' || c.startsWith('data '));
    const hasVal = cols.some(
      (c) =>
        c.includes('valor') ||
        c === 'amount' ||
        c.includes('entrada') ||
        c.includes('saida') ||
        c.includes('credito') ||
        c.includes('debito')
    );
    if (hasDate && hasVal) {
      headerIdx = i;
      headersNorm = cols;
      break;
    }
  }

  if (headerIdx === -1) {
    throw new Error('Não foi possível identificar as colunas de Data e Valor neste CSV.');
  }

  // Column indices
  const dateIdx = headersNorm.findIndex(
    (c) => c === 'data' || c === 'date' || c.includes('data da compra') || c.includes('data lancamento') || c.startsWith('data')
  );
  const descIdx = headersNorm.findIndex(
    (c) =>
      c === 'descricao' ||
      c === 'title' ||
      c === 'lancamento' ||
      c === 'historico' ||
      c === 'estabelecimento' ||
      c.includes('descricao') ||
      c.includes('titulo')
  );
  const titleIdx = headersNorm.findIndex(
    (c) =>
      c === 'titulo' ||
      c === 'operacao' ||
      c === 'transacao' ||
      c === 'tipo transacao' ||
      c === 'historico'
  );
  const detailsColIdx = headersNorm.findIndex(
    (c) =>
      c.includes('detalhes') ||
      c.includes('complemento') ||
      c.includes('observacao') ||
      c === 'memo' ||
      c.includes('informacoes adicionais')
  );
  const counterpartyColIdx = headersNorm.findIndex(
    (c) =>
      !c.includes('cartao') &&
      !c.includes('titular') &&
      (c.includes('destinatario') ||
        c.includes('favorecido') ||
        c.includes('beneficiario') ||
        c.includes('pagador') ||
        c.includes('remetente') ||
        c.includes('contraparte') ||
        c.includes('razao social') ||
        c === 'para' ||
        c === 'origem' ||
        c === 'destino')
  );
  const docColIdx = headersNorm.findIndex(
    (c) =>
      c.includes('cpf/cnpj') ||
      c === 'cpf' ||
      c === 'cnpj' ||
      c.includes('documento destinatario') ||
      c.includes('cpf/cnpj')
  );
  const bankColIdx = headersNorm.findIndex(
    (c) =>
      c.includes('banco destino') ||
      c.includes('banco origem') ||
      c.includes('banco contraparte') ||
      c.includes('instituicao') ||
      c === 'banco'
  );
  const methodColIdx = headersNorm.findIndex(
    (c) =>
      c.includes('forma de pagamento') ||
      c.includes('meio de pagamento') ||
      c === 'modalidade' ||
      c === 'canal'
  );
  const timeColIdx = headersNorm.findIndex((c) => c === 'hora' || c === 'horario');
  const resolvedDescIdx = descIdx !== -1 ? descIdx : detailsColIdx;

  const idIdx = headersNorm.findIndex((c) => c === 'identificador' || c === 'id' || c === 'fitid' || c.includes('documento'));
  const cardFinalIdx = headersNorm.findIndex((c) => c.includes('final do cartao') || c === 'final');
  const parcelaIdx = headersNorm.findIndex((c) => c.includes('parcela'));

  const inflowIdx = headersNorm.findIndex((c) => c.includes('entrada') || c === 'credito');
  const outflowIdx = headersNorm.findIndex((c) => c.includes('saida') || c === 'debito');
  const splitMode = inflowIdx !== -1 && outflowIdx !== -1;

  const exactAmountIdx = headersNorm.findIndex(
    (c) => c === 'valor (em r$)' || c === 'valor (r$)' || c === 'valor' || c === 'amount'
  );
  const brlAmountIdx = headersNorm.findIndex(
    (c) => c.includes('valor') && !c.includes('us$') && !c.includes('usd') && !c.includes('cotacao')
  );
  const anyAmountIdx = headersNorm.findIndex((c) => c.includes('valor'));
  const amountIdx = exactAmountIdx !== -1 ? exactAmountIdx : brlAmountIdx !== -1 ? brlAmountIdx : anyAmountIdx;
  const dcTypeIdx = headersNorm.findIndex((c) => c.includes('tipo lancamento') || c === 'tipo' || c === 'd/c');
  const balanceColIdx = headersNorm.findIndex((c) => c.includes('saldo'));

  // Auto-detect bank & credit card vs checking
  const isNubankCardHeader =
    headersNorm.includes('date') && headersNorm.includes('title') && headersNorm.includes('amount');
  const isC6CardHeader = cardFinalIdx !== -1 && parcelaIdx !== -1;
  const isCreditCard =
    isNubankCardHeader ||
    isC6CardHeader ||
    /fatura|cart[aã]o de cr[eé]dito|credit/i.test(preambleText + ' ' + fileName);

  let detectedBank = bankHint !== 'Detectar automático' ? bankHint : '';
  if (!detectedBank) {
    if (preambleNorm.includes('c6 bank') || preambleNorm.includes('banco c6') || isC6CardHeader || fileNorm.includes('c6')) {
      detectedBank = 'C6 Bank';
    } else if (
      preambleNorm.includes('nubank') ||
      isNubankCardHeader ||
      (headersNorm.includes('identificador') && headersNorm.includes('descricao')) ||
      fileNorm.includes('nubank') ||
      fileNorm.startsWith('nu_')
    ) {
      detectedBank = 'Nubank';
    } else if (preambleNorm.includes('banco do brasil') || preambleNorm.includes('dependencia origem') || fileNorm.includes('bb')) {
      detectedBank = 'Banco do Brasil';
    } else if (preambleNorm.includes('itau') || fileNorm.includes('itau')) {
      detectedBank = 'Itaú';
    } else if (preambleNorm.includes('inter') || fileNorm.includes('inter')) {
      detectedBank = 'Inter';
    } else if (preambleNorm.includes('bradesco') || fileNorm.includes('bradesco')) {
      detectedBank = 'Bradesco';
    } else if (preambleNorm.includes('santander') || fileNorm.includes('santander')) {
      detectedBank = 'Santander';
    } else if (preambleNorm.includes('caixa') || fileNorm.includes('caixa')) {
      detectedBank = 'Caixa';
    } else if (preambleNorm.includes('xp invest') || /(^|[^a-z])xp([-_ .]|$)/.test(fileNorm)) {
      detectedBank = 'XP';
    } else if (preambleNorm.includes('btg') || fileNorm.includes('btg')) {
      detectedBank = 'BTG Pactual';
    } else if (preambleNorm.includes('sicredi') || fileNorm.includes('sicredi')) {
      detectedBank = 'Sicredi';
    } else if (preambleNorm.includes('sicoob') || fileNorm.includes('sicoob')) {
      detectedBank = 'Sicoob';
    } else if (preambleNorm.includes('mercado pago') || fileNorm.includes('mercadopago')) {
      detectedBank = 'Mercado Pago';
    } else if (preambleNorm.includes('pagbank') || preambleNorm.includes('pagseguro') || fileNorm.includes('pagbank')) {
      detectedBank = 'PagBank';
    } else {
      detectedBank = 'Banco';
    }
  }

  const accountType: BankAccountType = isCreditCard
    ? 'credit_card'
    : /poupan[çc]a/i.test(preambleText)
    ? 'savings'
    : 'checking';

  const entries: ParsedStatementEntry[] = [];
  const dupCountMap = new Map<string, number>();
  const usedExternalIds = new Set<string>();

  let totalIncome = 0;
  let totalExpense = 0;
  let openingBalance: number | null = null;
  let closingBalance: number | null = null;
  let closingBalanceDate = '';
  let minDate = '';
  let maxDate = '';

  for (let i = headerIdx + 1; i < rawLines.length; i++) {
    const cols = splitCsvLine(rawLines[i], delimiter);
    if (cols.length < 2) continue;

    if (!accountNumber && cardFinalIdx !== -1 && cols[cardFinalIdx]) {
      const cardDigits = cols[cardFinalIdx].replace(/\D/g, '');
      if (cardDigits.length >= 4) accountNumber = cardDigits.slice(-4);
    }

    const dt = parseIsoFromAnyDate(cols[dateIdx] ?? '');
    const descRaw = (resolvedDescIdx !== -1 ? cols[resolvedDescIdx] : '') || '';
    const descNorm = normalizeText(descRaw);

    // Capture Saldo Anterior / Saldo Final summary rows without importing them as transactions
    const summaryKind = isSummaryBalanceLine(descNorm);
    if (summaryKind === 'opening') {
      const balVal =
        (amountIdx !== -1 ? parseSignedAmount(cols[amountIdx] ?? '') : null) ??
        (balanceColIdx !== -1 ? parseSignedAmount(cols[balanceColIdx] ?? '') : null);
      if (balVal !== null && openingBalance === null) {
        openingBalance = round2(balVal);
      }
      continue;
    }
    if (summaryKind === 'ignore') {
      continue;
    }
    if (summaryKind === 'closing') {
      const balVal =
        (amountIdx !== -1 ? parseSignedAmount(cols[amountIdx] ?? '') : null) ??
        (balanceColIdx !== -1 ? parseSignedAmount(cols[balanceColIdx] ?? '') : null);
      if (balVal !== null) {
        closingBalance = round2(balVal);
        if (dt) closingBalanceDate = dt;
      }
      continue;
    }

    if (!dt) continue;

    if (balanceColIdx !== -1) {
      const rowBal = parseSignedAmount(cols[balanceColIdx] ?? '');
      if (rowBal !== null && (!closingBalanceDate || dt >= closingBalanceDate)) {
        closingBalance = round2(rowBal);
        closingBalanceDate = dt;
      }
    }

    let type: TransactionType = 'expense';
    let amount = 0;

    if (splitMode) {
      const inAmt = Math.abs(parseSignedAmount(cols[inflowIdx] ?? '') ?? 0);
      const outAmt = Math.abs(parseSignedAmount(cols[outflowIdx] ?? '') ?? 0);
      if (inAmt > 0) {
        type = 'income';
        amount = round2(inAmt);
      } else if (outAmt > 0) {
        type = 'expense';
        amount = round2(outAmt);
      } else {
        continue;
      }
    } else if (amountIdx !== -1) {
      const rawSigned = parseSignedAmount(cols[amountIdx] ?? '');
      if (rawSigned === null || rawSigned === 0) continue;

      const dcFlag = dcTypeIdx !== -1 ? normalizeText(cols[dcTypeIdx] ?? '') : '';
      const isDebitFlag =
        /^(?:d|deb|debito|saida|enviado|enviada|pagamento|compra|saque|tarifa)\b/.test(dcFlag) ||
        /\b(?:debito|saida|enviado)\b/.test(dcFlag);
      const isCreditFlag =
        /^(?:c|cred|credito|entrada|recebido|recebida|deposito|estorno|rendimento)\b/.test(dcFlag) ||
        /\b(?:credito|entrada|recebido)\b/.test(dcFlag);

      if (isCreditCard) {
        // In credit card CSVs (Nubank & C6), positive values = purchase (expense), negative values = credit/refund/payment
        if (/pagamento recebido|inclusao de pagamento|pagamento da fatura/.test(descNorm)) {
          continue;
        }
        type = rawSigned < 0 ? 'income' : 'expense';
      } else if (isDebitFlag) {
        type = 'expense';
      } else if (isCreditFlag) {
        type = 'income';
      } else if (rawSigned < 0) {
        type = 'expense';
      } else if (looksLikeOutflowDescription(descNorm)) {
        type = 'expense';
      } else {
        type = 'income';
      }
      amount = round2(Math.abs(rawSigned));
    } else {
      continue;
    }

    const titleColVal =
      titleIdx !== -1 && titleIdx !== resolvedDescIdx ? (cols[titleIdx] ?? '').trim() : '';
    const detailsColVal =
      detailsColIdx !== -1 && detailsColIdx !== resolvedDescIdx
        ? (cols[detailsColIdx] ?? '').trim()
        : '';
    const explicitCounterparty =
      counterpartyColIdx !== -1 ? (cols[counterpartyColIdx] ?? '').trim() : '';
    const explicitDocument = docColIdx !== -1 ? (cols[docColIdx] ?? '').trim() : '';
    const explicitBank = bankColIdx !== -1 ? (cols[bankColIdx] ?? '').trim() : '';
    const explicitMethod = methodColIdx !== -1 ? (cols[methodColIdx] ?? '').trim() : '';
    const timeColVal = timeColIdx !== -1 ? (cols[timeColIdx] ?? '').trim() : '';

    let rawDesc = descRaw.replace(/\s+/g, ' ').trim();
    if (titleColVal && !normalizeText(rawDesc).includes(normalizeText(titleColVal))) {
      rawDesc = rawDesc ? `${titleColVal} - ${rawDesc}` : titleColVal;
    }

    const extracted = extractStatementEntryDetails({
      rawText: [rawDesc, detailsColVal].filter(Boolean).join(' - '),
      type,
      explicitCounterparty: explicitCounterparty || undefined,
      explicitDocument: explicitDocument || undefined,
      explicitBank: explicitBank || undefined,
      explicitMethod:
        explicitMethod || (isCreditCard ? 'Cartão de Crédito' : undefined),
      extraNotes: [
        detailsColVal && !normalizeText(rawDesc).includes(normalizeText(detailsColVal))
          ? detailsColVal
          : '',
        timeColVal ? `Hora: ${timeColVal}` : '',
      ].filter(Boolean),
    });

    let description = rawDesc;
    let hasInstallmentTag = false;
    if (parcelaIdx !== -1) {
      const parcela = (cols[parcelaIdx] ?? '').trim();
      if (parcela && !/^(unica|única|1\/1|-)$/i.test(parcela) && !description.includes(parcela)) {
        description = `${description} (${parcela})`;
        hasInstallmentTag = true;
      }
    }
    if (!hasInstallmentTag && extracted.counterpartyName) {
      description = enrichStatementDescription(description, extracted.counterpartyName, 140);
    }
    if (!description) {
      description = type === 'income' ? 'Crédito em conta' : 'Débito em conta';
    }
    description = description.slice(0, 140);

    if (type === 'income') totalIncome = round2(totalIncome + amount);
    else totalExpense = round2(totalExpense + amount);

    if (!minDate || dt < minDate) minDate = dt;
    if (!maxDate || dt > maxDate) maxDate = dt;

    const rawExt = idIdx !== -1 ? (cols[idIdx] ?? '').trim() : '';
    const baseKey = `${dt}|${type}|${amount}|${description}`;
    const occ = dupCountMap.get(baseKey) ?? 0;
    dupCountMap.set(baseKey, occ + 1);

    let externalId =
      rawExt && rawExt.length >= 6
        ? `csv_${normalizeText(normalizeBankName(detectedBank)).replace(/\s+/g, '_')}_${rawExt}`
        : deterministicExternalId(detectedBank, dt, type, amount, description, occ);
    if (usedExternalIds.has(externalId)) {
      let dupSuffix = 1;
      while (usedExternalIds.has(`${externalId}_dup${dupSuffix}`)) {
        dupSuffix++;
      }
      externalId = `${externalId}_dup${dupSuffix}`;
    }
    usedExternalIds.add(externalId);

    const catSearchText = [description, extracted.counterpartyName, extracted.statementDetails]
      .filter(Boolean)
      .join(' ');

    entries.push({
      tempId: `csv-${i}-${externalId}`,
      transaction_date: dt,
      description,
      amount,
      type,
      category_id: suggestCategoryForDescription(catSearchText, type, categories),
      external_id: externalId,
      counterparty_name: extracted.counterpartyName,
      counterparty_document: extracted.counterpartyDocument,
      counterparty_bank: extracted.counterpartyBank,
      payment_method: extracted.paymentMethod,
      statement_details: extracted.statementDetails,
    });
  }

  if (entries.length === 0) {
    throw new Error('Nenhuma movimentação financeira válida encontrada neste CSV.');
  }

  if (openingBalance === null && closingBalance !== null && !isCreditCard) {
    openingBalance = round2(closingBalance - (totalIncome - totalExpense));
  } else if (closingBalance === null && openingBalance !== null && !isCreditCard) {
    closingBalance = round2(openingBalance + (totalIncome - totalExpense));
  }

  return {
    bankName: detectedBank,
    accountType,
    accountNumber: finalizeAccountNumber(accountNumber, accountType),
    branch,
    fileName,
    fileFormat: 'csv',
    periodStart: minDate || null,
    periodEnd: maxDate || null,
    openingBalance,
    closingBalance,
    totalIncome,
    totalExpense,
    entries,
  };
}

export function matchBankAccount(
  parsed: ParsedBankStatement,
  accounts: BankAccount[]
): BankAccount | null {
  if (accounts.length === 0) return null;
  const parsedBank = normalizeBankName(parsed.bankName);
  const parsedAcctDigits = normalizeAccountDigits(parsed.accountNumber);

  // 1. Exact bank + exact account number (or credit card last 4)
  if (parsedAcctDigits) {
    const exactBoth = accounts.find((a) => {
      const aDigits = normalizeAccountDigits(a.account_number);
      const bankOk = normalizeBankName(a.bank_name) === parsedBank;
      if (!aDigits || !bankOk) return false;
      if (a.account_type === 'credit_card' || parsed.accountType === 'credit_card') {
        return aDigits.slice(-4) === parsedAcctDigits.slice(-4);
      }
      return aDigits === parsedAcctDigits || aDigits.endsWith(parsedAcctDigits) || parsedAcctDigits.endsWith(aDigits);
    });
    if (exactBoth) return exactBoth;

    // 2. Account digits alone
    const digitsOnly = accounts.find((a) => {
      const aDigits = normalizeAccountDigits(a.account_number);
      if (!aDigits) return false;
      if (a.account_type === 'credit_card' || parsed.accountType === 'credit_card') {
        return aDigits.slice(-4) === parsedAcctDigits.slice(-4) && a.account_type === parsed.accountType;
      }
      return aDigits === parsedAcctDigits;
    });
    if (digitsOnly) return digitsOnly;
  }

  // 3. Fallback when statement didn't expose account number: unique account matching bank + type
  const sameBankAndType = accounts.filter(
    (a) => normalizeBankName(a.bank_name) === parsedBank && a.account_type === parsed.accountType
  );
  if (sameBankAndType.length === 1) return sameBankAndType[0];

  const sameBank = accounts.filter((a) => normalizeBankName(a.bank_name) === parsedBank);
  if (sameBank.length === 1 && !parsedAcctDigits) return sameBank[0];

  return null;
}

function isoDateToEpochDays(iso: string): number {
  const [yStr, mStr, dStr] = iso.slice(0, 10).split('-');
  return Math.floor(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr)) / 86400000);
}

function tokenOverlapScore(a: string, b: string): number {
  const stop = new Set(['pix', 'de', 'da', 'do', 'para', 'em', 'no', 'na', 'compra', 'pagamento']);
  const tokensA = new Set(
    normalizeText(a)
      .split(/\W+/)
      .filter((t) => t.length >= 3 && !stop.has(t))
  );
  const tokensB = normalizeText(b)
    .split(/\W+/)
    .filter((t) => t.length >= 3 && !stop.has(t));
  let score = 0;
  for (const t of tokensB) {
    if (tokensA.has(t)) score += 1;
  }
  return score;
}

export function reconcileStatementEntries(
  parsed: ParsedBankStatement,
  existingTransactions: TransactionWithRelations[]
): {
  rows: ReconciliationRow[];
  unmatchedExisting: TransactionWithRelations[];
} {
  const usedExistingIds = new Set<string>();
  const rows: ReconciliationRow[] = [];
  const pendingIdx: number[] = [];

  const extIdMap = new Map<string, TransactionWithRelations>();
  for (const tx of existingTransactions) {
    if (tx.external_id) {
      extIdMap.set(tx.external_id, tx);
    }
  }

  // Pass 1A: exact external_id match -> duplicate (do not re-import)
  for (let i = 0; i < parsed.entries.length; i++) {
    const entry = parsed.entries[i];
    const dup = extIdMap.get(entry.external_id);
    if (dup && !usedExistingIds.has(dup.id)) {
      usedExistingIds.add(dup.id);
      rows.push({
        entry,
        status: 'duplicate',
        selected: false,
        matchedTransaction: dup,
        daysDiff: 0,
      });
    } else {
      rows.push({
        entry,
        status: 'new',
        selected: true,
      });
      pendingIdx.push(i);
    }
  }

  // Pass 1B: exact content / already-reconciled match (same date + type + amount + exact or overlapping reconciled description)
  const stillPendingIdx: number[] = [];
  for (const idx of pendingIdx) {
    const entry = rows[idx].entry;
    const entryDate = entry.transaction_date.slice(0, 10);
    const entryDescNorm = normalizeText(entry.description);

    let contentDup: TransactionWithRelations | null = null;
    for (const tx of existingTransactions) {
      if (usedExistingIds.has(tx.id)) continue;
      if (tx.type !== entry.type) continue;
      if (tx.transaction_date.slice(0, 10) !== entryDate) continue;
      if (Math.abs(tx.amount - entry.amount) >= 0.01) continue;

      const txDescNorm = normalizeText(tx.description);
      if (
        txDescNorm === entryDescNorm ||
        (Boolean(tx.reconciled) && tokenOverlapScore(entry.description, tx.description) > 0)
      ) {
        contentDup = tx;
        break;
      }
    }

    if (contentDup) {
      usedExistingIds.add(contentDup.id);
      rows[idx] = {
        entry,
        status: 'duplicate',
        selected: false,
        matchedTransaction: contentDup,
        daysDiff: 0,
      };
    } else {
      stillPendingIdx.push(idx);
    }
  }

  // Pass 2: fuzzy match with unreconciled manual/photo entries (exact amount + same type + date within +-3 days)
  for (const idx of stillPendingIdx) {
    const entry = rows[idx].entry;
    const entryDays = isoDateToEpochDays(entry.transaction_date);

    let bestCandidate: TransactionWithRelations | null = null;
    let bestDayDiff = 999;
    let bestScore = -1;

    for (const tx of existingTransactions) {
      if (usedExistingIds.has(tx.id)) continue;
      if (tx.reconciled) continue;
      if (tx.type !== entry.type) continue;
      if (Math.abs(tx.amount - entry.amount) >= 0.01) continue;

      const diff = Math.abs(entryDays - isoDateToEpochDays(tx.transaction_date));
      if (diff > 3) continue;

      const overlap = tokenOverlapScore(entry.description, tx.description);
      if (
        bestCandidate === null ||
        overlap > bestScore ||
        (overlap === bestScore && diff < bestDayDiff)
      ) {
        bestCandidate = tx;
        bestDayDiff = diff;
        bestScore = overlap;
      }
    }

    if (bestCandidate) {
      usedExistingIds.add(bestCandidate.id);
      rows[idx] = {
        entry,
        status: 'matched',
        selected: true,
        matchedTransaction: bestCandidate,
        daysDiff: bestDayDiff,
      };
    }
  }

  const unmatchedExisting = existingTransactions.filter((tx) => {
    if (usedExistingIds.has(tx.id)) return false;
    if (parsed.periodStart && tx.transaction_date < parsed.periodStart) return false;
    if (parsed.periodEnd && tx.transaction_date > parsed.periodEnd) return false;
    return true;
  });

  return { rows, unmatchedExisting };
}

export function computeReconciliationSummary(
  parsed: ParsedBankStatement,
  rows: ReconciliationRow[],
  unmatchedExisting: TransactionWithRelations[],
  includeOpeningBalance = false
): ReconciliationSummary {
  const statementIncome = round2(parsed.totalIncome);
  const statementExpense = round2(parsed.totalExpense);
  const statementNet = round2(statementIncome - statementExpense);

  let appIncomeAfter = 0;
  let appExpenseAfter = 0;

  let newCount = 0;
  let matchedCount = 0;
  let duplicateCount = 0;
  let selectedNewCount = 0;
  let selectedMatchedCount = 0;

  for (const row of rows) {
    if (row.status === 'new') newCount++;
    else if (row.status === 'matched') matchedCount++;
    else duplicateCount++;

    const countsTowardApp =
      row.status === 'duplicate' ||
      (row.status === 'matched' && Boolean(row.matchedTransaction)) ||
      (row.status === 'new' && row.selected);

    if (row.status === 'new' && row.selected) selectedNewCount++;
    if (row.status === 'matched' && row.selected) selectedMatchedCount++;

    if (countsTowardApp) {
      if (row.entry.type === 'income') {
        appIncomeAfter = round2(appIncomeAfter + row.entry.amount);
      } else {
        appExpenseAfter = round2(appExpenseAfter + row.entry.amount);
      }
    }
  }

  void includeOpeningBalance;

  for (const tx of unmatchedExisting) {
    if (isOpeningBalanceTransaction(tx)) continue;
    if (tx.type === 'income') {
      appIncomeAfter = round2(appIncomeAfter + tx.amount);
    } else {
      appExpenseAfter = round2(appExpenseAfter + tx.amount);
    }
  }

  const appNetAfter = round2(appIncomeAfter - appExpenseAfter);
  const incomeDiff = round2(statementIncome - appIncomeAfter);
  const expenseDiff = round2(statementExpense - appExpenseAfter);
  const netDiff = round2(statementNet - appNetAfter);

  const projectedClosingBalance =
    parsed.openingBalance !== null
      ? round2(parsed.openingBalance + (appIncomeAfter - appExpenseAfter))
      : parsed.closingBalance !== null && parsed.accountType === 'credit_card'
      ? round2(appExpenseAfter - appIncomeAfter)
      : null;

  return {
    statementIncome,
    statementExpense,
    statementNet,
    appIncomeAfter,
    appExpenseAfter,
    appNetAfter,
    incomeDiff,
    expenseDiff,
    netDiff,
    openingBalance: parsed.openingBalance,
    closingBalance: parsed.closingBalance,
    projectedClosingBalance,
    newCount,
    matchedCount,
    duplicateCount,
    unmatchedExistingCount: unmatchedExisting.length,
    selectedNewCount,
    selectedMatchedCount,
  };
}
