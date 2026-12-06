import { isValidCnpj, isValidCpf } from './plans';
import { cleanPhoneDigits, normalizeBrPhoneE164 } from './phone';

export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'random';

export const PIX_KEY_TYPE_LABELS: Record<PixKeyType, string> = {
  cpf: 'CPF',
  cnpj: 'CNPJ',
  phone: 'Celular',
  email: 'E-mail',
  random: 'Chave aleatória (EVP)',
};

export function sanitizePixText(raw: string | null | undefined, maxLen: number): string {
  const normalized = String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 \-./]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized.slice(0, maxLen);
}

export function normalizePixKey(type: PixKeyType, raw: string | null | undefined): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';

  switch (type) {
    case 'cpf':
    case 'cnpj':
      return trimmed.replace(/\D+/g, '');
    case 'phone': {
      const e164 = normalizeBrPhoneE164(trimmed);
      return e164 ? `+${e164}` : '';
    }
    case 'email':
      return trimmed.toLowerCase();
    case 'random':
      return trimmed.toLowerCase();
  }
}

export function isValidPixKey(type: PixKeyType, raw: string | null | undefined): boolean {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return false;

  switch (type) {
    case 'cpf':
      return isValidCpf(trimmed);
    case 'cnpj':
      return isValidCnpj(trimmed);
    case 'phone':
      return normalizeBrPhoneE164(trimmed).length >= 12;
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) && trimmed.length <= 77;
    case 'random':
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
  }
}

export function formatPixKeyDisplay(type: PixKeyType | null | undefined, key: string | null | undefined): string {
  const clean = String(key ?? '').trim();
  if (!clean) return '';
  if (type === 'cpf') {
    const d = cleanPhoneDigits(clean);
    if (d.length === 11) {
      return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    }
  }
  if (type === 'cnpj') {
    const d = cleanPhoneDigits(clean);
    if (d.length === 14) {
      return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    }
  }
  return clean;
}

function tlv(id: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${id}${len}${value}`;
}

export function computeCrc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function generatePixBrCode(params: {
  pixKeyType: PixKeyType;
  pixKey: string;
  merchantName: string;
  merchantCity?: string | null;
  amount?: number;
  txid?: string;
  description?: string;
}): string {
  const normalizedKey = normalizePixKey(params.pixKeyType, params.pixKey);
  if (!normalizedKey) {
    throw new Error('Chave Pix inválida para gerar o código.');
  }

  const merchantName = sanitizePixText(params.merchantName, 25) || 'FAMICASH USUARIO';
  const merchantCity = sanitizePixText(params.merchantCity || 'BRASIL', 15) || 'BRASIL';
  const rawTxid = (params.txid ?? 'FAMICASH')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 25);
  const txid = rawTxid || 'FAMICASH';

  let merchantAccountInfo = tlv('00', 'br.gov.bcb.pix') + tlv('01', normalizedKey.slice(0, 77));
  const cleanDesc = sanitizePixText(params.description, 40);
  if (cleanDesc && merchantAccountInfo.length + 4 + cleanDesc.length <= 99) {
    merchantAccountInfo += tlv('02', cleanDesc);
  }

  const parts: string[] = [
    tlv('00', '01'),
    tlv('26', merchantAccountInfo),
    tlv('52', '0000'),
    tlv('53', '986'),
  ];

  const cleanAmount = Number(params.amount ?? 0);
  if (Number.isFinite(cleanAmount) && cleanAmount > 0) {
    parts.push(tlv('54', cleanAmount.toFixed(2)));
  }

  parts.push(
    tlv('58', 'BR'),
    tlv('59', merchantName),
    tlv('60', merchantCity),
    tlv('62', tlv('05', txid))
  );

  const basePayload = parts.join('') + '6304';
  return basePayload + computeCrc16Ccitt(basePayload);
}
