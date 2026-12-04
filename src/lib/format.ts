const CURRENCY_FORMATTER = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

const MONTHS_PT_BR = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export function formatCurrency(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return CURRENCY_FORMATTER.format(safe);
}

/**
 * Parses Brazilian or standard decimal currency inputs like "1.250,50", "240,00" or "240.50".
 */
export function parseCurrencyInput(raw: string): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[^\d.,-]/g, '').trim();
  if (!cleaned) return 0;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');

  let normalized = cleaned;
  if (lastComma > lastDot) {
    // Brazilian format: dots are thousand separators, comma is decimal
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (lastDot > lastComma && lastComma !== -1) {
    // US format with thousand commas: 1,250.50
    normalized = cleaned.replace(/,/g, '');
  } else if (lastComma !== -1) {
    normalized = cleaned.replace(',', '.');
  }

  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100) / 100;
}

/**
 * Formats ISO date string (YYYY-MM-DD or full ISO timestamp) to DD/MM/AAAA
 * without timezone off-by-one shifts.
 */
export function formatDateBR(isoDate: string | null | undefined): string {
  if (!isoDate) return '';
  const datePart = isoDate.slice(0, 10);
  const parts = datePart.split('-');
  if (parts.length !== 3) return isoDate;
  const [year, month, day] = parts;
  if (!year || !month || !day) return isoDate;
  return `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`;
}

export function getTodayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getCurrentMonthPeriod(): { year: number; month: number } {
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
  };
}

export function formatMonthYear(year: number, month: number): string {
  const name = MONTHS_PT_BR[month - 1] ?? '';
  return `${name} de ${year}`;
}

export function shiftMonthPeriod(
  period: { year: number; month: number },
  delta: number
): { year: number; month: number } {
  const totalMonths = period.year * 12 + (period.month - 1) + delta;
  const newYear = Math.floor(totalMonths / 12);
  const newMonth = ((totalMonths % 12) + 12) % 12 + 1;
  return { year: newYear, month: newMonth };
}

export function addMonthsToISO(
  isoDate: string,
  monthsToAdd = 1,
  preferredDay?: number | null
): string {
  const [yStr, mStr, dStr] = isoDate.slice(0, 10).split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = Number(mStr) || 1;
  const day = preferredDay && preferredDay >= 1 && preferredDay <= 31 ? preferredDay : Number(dStr) || 1;

  const shifted = shiftMonthPeriod({ year, month }, monthsToAdd);
  const maxDayInTarget = new Date(Date.UTC(shifted.year, shifted.month, 0)).getUTCDate();
  const clampedDay = Math.min(Math.max(1, day), maxDayInTarget);
  return `${shifted.year}-${String(shifted.month).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function getInitials(name: string | null | undefined): string {
  if (!name) return '?';
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function buildInviteLink(inviteCode: string): string {
  const configuredUrl = import.meta.env.VITE_APP_URL?.trim().replace(/\/+$/, '');
  const baseUrl =
    configuredUrl ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://famicash.lynxems.com.br');
  return `${baseUrl}/?invite=${encodeURIComponent(inviteCode)}`;
}

export function buildWhatsAppShareUrl(groupName: string, inviteCode: string): string {
  const link = buildInviteLink(inviteCode);
  const text = `Olá! Estou te convidando para participar do grupo "${groupName}" no FamiCash.\n\nUse o código ${inviteCode} ou acesse o link:\n${link}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
