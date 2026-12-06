/**
 * FamiCash — Validação e normalização estrita de telefone brasileiro (WhatsApp / Evolution API)
 */

const VALID_BR_DDDS = new Set([
  11, 12, 13, 14, 15, 16, 17, 18, 19, // SP
  21, 22, 24, // RJ
  27, 28, // ES
  31, 32, 33, 34, 35, 37, 38, // MG
  41, 42, 43, 44, 45, 46, // PR
  47, 48, 49, // SC
  51, 53, 54, 55, // RS
  61, // DF
  62, 64, // GO
  63, // TO
  65, 66, // MT
  67, // MS
  68, // AC
  69, // RO
  71, 73, 74, 75, 77, // BA
  79, // SE
  81, 87, // PE
  82, // AL
  83, // PB
  84, // RN
  85, 88, // CE
  86, 89, // PI
  91, 93, 94, // PA
  92, 97, // AM
  95, // RR
  96, // AP
  98, 99, // MA
]);

export function cleanPhoneDigits(raw: string | null | undefined): string {
  return String(raw ?? '').replace(/\D+/g, '');
}

/**
 * Normaliza telefone brasileiro para E.164 sem '+' (ex.: 5531995574906).
 * Aceita 10/11 dígitos nacionais ou 12/13 dígitos iniciados por 55.
 * Retorna '' se inválido.
 */
export function normalizeBrPhoneE164(raw: string | null | undefined): string {
  let digits = cleanPhoneDigits(raw);
  if (!digits) return '';

  // Remove zero inicial opcional de discagem (031995574906 -> 31995574906)
  if ((digits.length === 11 || digits.length === 12) && digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    digits = digits.slice(2);
  }

  if (digits.length !== 10 && digits.length !== 11) {
    return '';
  }

  const ddd = Number(digits.slice(0, 2));
  if (!VALID_BR_DDDS.has(ddd)) {
    return '';
  }

  const subscriber = digits.slice(2);
  if (/^(\d)\1+$/.test(subscriber)) {
    return '';
  }

  // Celular de 11 dígitos no Brasil começa com 9 (ou números 6..9 válidos historicamente)
  if (digits.length === 11 && subscriber[0] !== '9') {
    return '';
  }
  // Fixo de 10 dígitos não começa com 0 ou 1
  if (digits.length === 10 && (subscriber[0] === '0' || subscriber[0] === '1')) {
    return '';
  }

  return `55${digits}`;
}

export function isValidBrPhone(raw: string | null | undefined): boolean {
  return normalizeBrPhoneE164(raw) !== '';
}

export function formatBrPhoneInput(raw: string | null | undefined): string {
  let digits = cleanPhoneDigits(raw);
  if (digits.startsWith('55') && digits.length > 11) {
    digits = digits.slice(2);
  }
  digits = digits.slice(0, 11);

  if (digits.length === 0) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
}

export function formatBrPhoneDisplay(raw: string | null | undefined): string {
  const e164 = normalizeBrPhoneE164(raw);
  if (!e164) return formatBrPhoneInput(raw);
  return formatBrPhoneInput(e164.slice(2));
}

export function buildWhatsAppDirectUrl(phoneE164: string, text: string): string {
  const normalized = normalizeBrPhoneE164(phoneE164) || cleanPhoneDigits(phoneE164);
  if (!normalized) return `https://wa.me/?text=${encodeURIComponent(text)}`;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`;
}
