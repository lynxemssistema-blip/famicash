import {
  decodeStatementBuffer,
  deterministicExternalId,
  enrichStatementDescription,
  extractStatementEntryDetails,
  normalizeAccountDigits,
  normalizeBankName,
  parseCsvStatement,
  parseOfxStatement,
  suggestCategoryForDescription,
  type ParsedBankStatement,
  type ParsedStatementEntry,
} from '../lib/bankStatement';
import { getTodayISO } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { BankAccountType, Category, TransactionType } from '../types/database';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      const commaIdx = dataUrl.indexOf(',');
      resolve(commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl);
    };
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo selecionado.'));
    reader.readAsDataURL(file);
  });
}

function buildDemoStatement(bankHint: string, categories: Category[], fileName: string): ParsedBankStatement {
  const today = getTodayISO();
  const ym = today.slice(0, 7);
  const bankName = bankHint !== 'Detectar automático' ? bankHint : 'Nubank';
  const isCard = /fatura|cartao|cartão|c6.*4829/i.test(fileName);
  const accountType: BankAccountType = isCard ? 'credit_card' : 'checking';
  const accountNumber = isCard ? '4829' : '94812-3';

  const rawRows: Array<{
    date: string;
    desc: string;
    amount: number;
    type: TransactionType;
    counterparty_name?: string;
    counterparty_document?: string;
    counterparty_bank?: string;
    payment_method?: string;
    statement_details?: string;
  }> = isCard
    ? [
        {
          date: `${ym}-03`,
          desc: 'Amazon Brasil (2/5)',
          amount: 189.9,
          type: 'expense',
          counterparty_name: 'Amazon Brasil',
          payment_method: 'Cartão de Crédito',
          statement_details: 'Compra online Amazon.com.br Parcela 2/5',
        },
        {
          date: `${ym}-06`,
          desc: 'Drogasil Farmácia',
          amount: 112.4,
          type: 'expense',
          counterparty_name: 'Raia Drogasil S.A.',
          payment_method: 'Cartão de Crédito',
          statement_details: 'Drogasil Filial Savassi • Pagamento por aproximação',
        },
        {
          date: `${ym}-09`,
          desc: 'Posto Ipiranga',
          amount: 230.0,
          type: 'expense',
          counterparty_name: 'Auto Posto Ipiranga Ltda',
          payment_method: 'Cartão de Crédito',
          statement_details: 'Abastecimento combustivel • Final 4829',
        },
      ]
    : [
        {
          date: `${ym}-01`,
          desc: 'TED Recebida — Empresa Demo S.A.',
          amount: 5800.0,
          type: 'income',
          counterparty_name: 'Empresa Demo Tecnologia S.A.',
          counterparty_document: '12.345.678/0001-99',
          counterparty_bank: 'Itaú',
          payment_method: 'TED',
          statement_details: 'TED Recebida - Empresa Demo Tecnologia S.A. • 12.345.678/0001-99 • Banco Itaú Ag 0412',
        },
        {
          date: `${ym}-05`,
          desc: 'Pix Enviado — Maria Aparecida Silva',
          amount: 2450.0,
          type: 'expense',
          counterparty_name: 'Maria Aparecida Silva',
          counterparty_document: '•••.456.789-••',
          counterparty_bank: 'Banco do Brasil',
          payment_method: 'Pix',
          statement_details: 'Transferência enviada pelo Pix - Maria Aparecida Silva - •••.456.789-•• - Banco do Brasil (Aluguel)',
        },
        {
          date: `${ym}-08`,
          desc: 'Pix Enviado — Supermercados Assaí Atacadista',
          amount: 842.6,
          type: 'expense',
          counterparty_name: 'Sendas Distribuidora S/A (Assaí)',
          counterparty_document: '06.057.223/0001-71',
          counterparty_bank: 'Bradesco',
          payment_method: 'Pix',
          statement_details: 'Pagamento Pix QR Code • Sendas Distribuidora S/A (Assaí) • 06.057.223/0001-71',
        },
        {
          date: `${ym}-11`,
          desc: 'Boleto Pago — Cemig Distribuição S.A.',
          amount: 465.2,
          type: 'expense',
          counterparty_name: 'Cemig Distribuição S.A.',
          counterparty_document: '06.981.180/0001-16',
          payment_method: 'Boleto',
          statement_details: 'Pagamento de conta de energia elétrica • Cemig Distribuição S.A.',
        },
      ];

  let totalIncome = 0;
  let totalExpense = 0;
  const entries: ParsedStatementEntry[] = rawRows.map((r, i) => {
    if (r.type === 'income') totalIncome += r.amount;
    else totalExpense += r.amount;
    const extId = deterministicExternalId(bankName, r.date, r.type, r.amount, r.desc, i);
    return {
      tempId: `demo-stmt-${i}`,
      transaction_date: r.date,
      description: r.desc,
      amount: r.amount,
      type: r.type,
      category_id: suggestCategoryForDescription(
        `${r.desc} ${r.counterparty_name ?? ''} ${r.statement_details ?? ''}`,
        r.type,
        categories
      ),
      external_id: extId,
      counterparty_name: r.counterparty_name,
      counterparty_document: r.counterparty_document,
      counterparty_bank: r.counterparty_bank,
      payment_method: r.payment_method,
      statement_details: r.statement_details,
    };
  });

  return {
    bankName,
    accountType,
    accountNumber,
    branch: isCard ? '' : '0001',
    fileName,
    fileFormat: 'pdf',
    periodStart: `${ym}-01`,
    periodEnd: `${ym}-15`,
    openingBalance: isCard ? null : 1200,
    closingBalance: isCard ? Math.round(totalExpense * 100) / 100 : Math.round((1200 + totalIncome - totalExpense) * 100) / 100,
    totalIncome: Math.round(totalIncome * 100) / 100,
    totalExpense: Math.round(totalExpense * 100) / 100,
    entries,
    warning: 'Simulação Demo offline — em produção lê o PDF real via IA Gemini 2.5 Flash.',
  };
}

export async function parseStatementFile(params: {
  file: File;
  bankHint: string;
  categories: Category[];
  mode: 'supabase' | 'demo';
}): Promise<ParsedBankStatement> {
  const { file, bankHint, categories, mode } = params;
  const lowerName = file.name.toLowerCase();

  if (lowerName.endsWith('.ofx') || lowerName.endsWith('.qfx')) {
    const buffer = await file.arrayBuffer();
    const text = decodeStatementBuffer(buffer);
    return parseOfxStatement(text, bankHint, categories, file.name);
  }

  if (lowerName.endsWith('.csv') || lowerName.endsWith('.txt')) {
    const buffer = await file.arrayBuffer();
    const text = decodeStatementBuffer(buffer);
    return parseCsvStatement(text, bankHint, categories, file.name);
  }

  if (!lowerName.endsWith('.pdf') && file.type !== 'application/pdf') {
    throw new Error('Formato não suportado. Envie um arquivo OFX, CSV ou PDF do seu banco.');
  }

  if (mode === 'demo') {
    await new Promise((r) => window.setTimeout(r, 700));
    return buildDemoStatement(bankHint, categories, file.name);
  }

  if (!supabase) {
    throw new Error('Supabase não configurado neste ambiente.');
  }

  if (file.size > 6 * 1024 * 1024) {
    throw new Error('O PDF excede 6 MB. Exporte em OFX/CSV ou divida por mês.');
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new Error('Sessão expirada. Faça login novamente para importar PDF.');
  }

  const pdfBase64 = await fileToBase64(file);
  const res = await fetch('/api/parse-statement.php', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      pdf_base64: pdfBase64,
      bank_hint: bankHint,
      file_name: file.name,
      categories: categories.map((c) => ({ id: c.id, name: c.name, type: c.type })),
    }),
  });

  const text = await res.text();
  let payload: {
    ok?: boolean;
    error?: string;
    result?: {
      bank_name?: string;
      account_type?: BankAccountType;
      account_number?: string;
      branch?: string;
      period_start?: string | null;
      period_end?: string | null;
      opening_balance?: number | null;
      closing_balance?: number | null;
      warning?: string;
      entries?: Array<{
        transaction_date: string;
        description: string;
        counterparty_name?: string;
        counterparty_document?: string;
        counterparty_bank?: string;
        payment_method?: string;
        statement_details?: string;
        amount: number;
        type: TransactionType;
        category_id: string;
      }>;
    };
  } | null = null;

  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error('A leitura automática de extrato PDF (/api/parse-statement.php) funciona após publicar na Hostinger.');
  }

  if (!res.ok || payload?.error || !payload?.result) {
    throw new Error(payload?.error || 'Não foi possível extrair os lançamentos deste PDF.');
  }

  const r = payload.result;
  const bankName = normalizeBankName(r.bank_name || (bankHint !== 'Detectar automático' ? bankHint : 'Banco'));
  const accountType: BankAccountType =
    r.account_type === 'credit_card' || r.account_type === 'savings' ? r.account_type : 'checking';
  const accountNumber = normalizeAccountDigits(r.account_number || '').length > 0
    ? String(r.account_number).trim()
    : '';

  const dupCountMap = new Map<string, number>();
  const usedExternalIds = new Set<string>();
  let totalIncome = 0;
  let totalExpense = 0;

  const entries: ParsedStatementEntry[] = (r.entries ?? []).map((item, i) => {
    const type: TransactionType = item.type === 'income' ? 'income' : 'expense';
    const amount = Math.round(Math.abs(Number(item.amount || 0)) * 100) / 100;
    const rawDesc = (item.description || (type === 'income' ? 'Crédito' : 'Débito')).trim();
    const extracted = extractStatementEntryDetails({
      rawText: [rawDesc, item.statement_details].filter(Boolean).join(' - '),
      type,
      explicitCounterparty: item.counterparty_name?.trim() || undefined,
      explicitDocument: item.counterparty_document?.trim() || undefined,
      explicitBank: item.counterparty_bank?.trim() || undefined,
      explicitMethod:
        item.payment_method?.trim() ||
        (accountType === 'credit_card' ? 'Cartão de Crédito' : undefined),
    });
    const desc = enrichStatementDescription(rawDesc, extracted.counterpartyName, 140);

    if (type === 'income') totalIncome += amount;
    else totalExpense += amount;

    const baseKey = `${item.transaction_date}|${type}|${amount}|${desc}`;
    const occ = dupCountMap.get(baseKey) ?? 0;
    dupCountMap.set(baseKey, occ + 1);

    let extId = deterministicExternalId(bankName, item.transaction_date, type, amount, desc, occ);
    if (usedExternalIds.has(extId)) {
      let dupSuffix = 1;
      while (usedExternalIds.has(`${extId}_dup${dupSuffix}`)) {
        dupSuffix++;
      }
      extId = `${extId}_dup${dupSuffix}`;
    }
    usedExternalIds.add(extId);
    const catOk = categories.some((c) => c.id === item.category_id && c.type === type);
    const catText = [desc, extracted.counterpartyName, extracted.statementDetails]
      .filter(Boolean)
      .join(' ');

    return {
      tempId: `pdf-${i}-${extId}`,
      transaction_date: item.transaction_date,
      description: desc,
      amount,
      type,
      category_id: catOk ? item.category_id : suggestCategoryForDescription(catText, type, categories),
      external_id: extId,
      counterparty_name: extracted.counterpartyName,
      counterparty_document: extracted.counterpartyDocument,
      counterparty_bank: extracted.counterpartyBank,
      payment_method: extracted.paymentMethod,
      statement_details: extracted.statementDetails,
    };
  });

  if (entries.length === 0) {
    throw new Error('Nenhuma movimentação encontrada neste PDF.');
  }

  return {
    bankName,
    accountType,
    accountNumber,
    branch: (r.branch || '').trim(),
    fileName: file.name,
    fileFormat: 'pdf',
    periodStart: r.period_start ?? null,
    periodEnd: r.period_end ?? null,
    openingBalance: r.opening_balance ?? null,
    closingBalance: r.closing_balance ?? null,
    totalIncome: Math.round(totalIncome * 100) / 100,
    totalExpense: Math.round(totalExpense * 100) / 100,
    entries,
    warning: r.warning || undefined,
  };
}
