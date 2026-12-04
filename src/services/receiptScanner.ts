import { getTodayISO } from '../lib/format';
import { compressReceiptImage, type CompressedReceiptImage } from '../lib/imageCompress';
import { supabase } from '../lib/supabase';
import type { Category, TransactionType } from '../types/database';

export type ScanConfidence = 'high' | 'medium' | 'low';

export interface ReceiptScanResult {
  is_receipt: boolean;
  description: string;
  amount: number;
  transaction_date: string;
  type: TransactionType;
  category_id: string;
  confidence: ScanConfidence;
  items_summary: string;
  warning: string;
}

export interface ScanReceiptOutput {
  result: ReceiptScanResult;
  previewDataUrl: string;
}

export function normalizeReceiptResult(
  raw: Partial<ReceiptScanResult> | null | undefined,
  categories: Category[],
  fallbackDate = getTodayISO()
): ReceiptScanResult {
  const isReceipt = raw?.is_receipt !== false;
  const type: TransactionType = raw?.type === 'income' ? 'income' : 'expense';

  const rawAmount = Number(raw?.amount ?? 0);
  const amount = Number.isFinite(rawAmount) && rawAmount > 0 ? Math.round(rawAmount * 100) / 100 : 0;

  const rawDate = typeof raw?.transaction_date === 'string' ? raw.transaction_date.trim() : '';
  const transaction_date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : fallbackDate;

  const rawCatId = typeof raw?.category_id === 'string' ? raw.category_id.trim() : '';
  const matchedCat = categories.find((c) => c.id === rawCatId && c.type === type);
  const fallbackCat = categories.find((c) => c.type === type) ?? categories[0];
  const category_id = matchedCat?.id ?? fallbackCat?.id ?? '';

  const rawDesc = typeof raw?.description === 'string' ? raw.description.trim() : '';
  const description = rawDesc.slice(0, 80) || (isReceipt ? 'Despesa da notinha' : '');

  const confidence: ScanConfidence =
    raw?.confidence === 'high' || raw?.confidence === 'low' ? raw.confidence : 'medium';

  return {
    is_receipt: isReceipt,
    description,
    amount,
    transaction_date,
    type,
    category_id,
    confidence,
    items_summary: typeof raw?.items_summary === 'string' ? raw.items_summary.trim().slice(0, 120) : '',
    warning: typeof raw?.warning === 'string' ? raw.warning.trim().slice(0, 160) : '',
  };
}

export async function scanReceipt(params: {
  file: File;
  compressed?: CompressedReceiptImage;
  categories: Category[];
  mode: 'supabase' | 'demo';
}): Promise<ScanReceiptOutput> {
  const { file, categories, mode } = params;
  const compressed = params.compressed ?? (await compressReceiptImage(file));
  const todayDate = getTodayISO();

  if (mode === 'demo') {
    await new Promise((r) => window.setTimeout(r, 750));
    const marketCat =
      categories.find((c) => c.type === 'expense' && c.name.toLowerCase().includes('supermercado')) ??
      categories.find((c) => c.type === 'expense');

    return {
      previewDataUrl: compressed.previewDataUrl,
      result: normalizeReceiptResult(
        {
          is_receipt: true,
          description: 'Supermercado (Leitura Demo IA)',
          amount: 148.9,
          transaction_date: todayDate,
          type: 'expense',
          category_id: marketCat?.id ?? '',
          confidence: 'high',
          items_summary: 'Simulação offline — em produção lê sua foto real com Gemini 2.5 Flash',
          warning: '',
        },
        categories,
        todayDate
      ),
    };
  }

  if (!supabase) {
    throw new Error('Supabase não configurado neste ambiente.');
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new Error('Faça login novamente para usar a leitura por IA.');
  }

  const res = await fetch('/api/scan-receipt.php', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      image_base64: compressed.base64,
      mime_type: compressed.mimeType,
      today_date: todayDate,
      categories: categories.map((c) => ({ id: c.id, name: c.name, type: c.type })),
    }),
  });

  const text = await res.text();
  let payload: { ok?: boolean; result?: Partial<ReceiptScanResult>; error?: string } | null = null;
  try {
    payload = JSON.parse(text) as { ok?: boolean; result?: Partial<ReceiptScanResult>; error?: string };
  } catch {
    throw new Error(
      'O endpoint de IA (/api/scan-receipt.php) funciona após publicar na Hostinger.'
    );
  }

  if (!res.ok || payload?.error || !payload?.result) {
    throw new Error(payload?.error || 'Não foi possível ler os dados da notinha.');
  }

  return {
    previewDataUrl: compressed.previewDataUrl,
    result: normalizeReceiptResult(payload.result, categories, todayDate),
  };
}
