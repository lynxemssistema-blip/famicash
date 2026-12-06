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

export const HIDDEN_CURRENCY_MASK = 'R$ •••••';

export function formatCurrency(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return CURRENCY_FORMATTER.format(safe);
}

export function formatDisplayCurrency(value: number, hideValues = false): string {
  return hideValues ? HIDDEN_CURRENCY_MASK : formatCurrency(value);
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

export function maskDateBR(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

export function maskTimeBR(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

export function formatDateToBRInput(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = String(date.getFullYear());
  return `${day}/${month}/${year}`;
}

export function formatTimeToBRInput(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function isoToDateBRInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const datePart = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return '';
  return formatDateBR(datePart);
}

function parseDateBRParts(
  dateBR: string
): { year: number; month: number; day: number; dayStr: string; monthStr: string; yearStr: string } | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dateBR.trim());
  if (!match) return null;
  const [, dayStr, monthStr, yearStr] = match;
  const day = Number(dayStr);
  const month = Number(monthStr);
  const year = Number(yearStr);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day, dayStr, monthStr, yearStr };
}

export function parseDateBRToEndIso(dateBR: string): string | null {
  const clean = dateBR.trim();
  if (!clean) return null;
  const parts = parseDateBRParts(clean);
  if (!parts) {
    throw new Error('Informe uma data válida no padrão Brasil (DD/MM/AAAA).');
  }
  return `${parts.yearStr}-${parts.monthStr}-${parts.dayStr}T23:59:59.000Z`;
}

export function parseDateTimeBRToIso(dateBR: string, timeBR: string): string {
  const dateParts = parseDateBRParts(dateBR);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeBR.trim());
  const hours = timeMatch ? Number(timeMatch[1]) : -1;
  const minutes = timeMatch ? Number(timeMatch[2]) : -1;
  if (!dateParts || !timeMatch || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    throw new Error('Informe data e hora válidas no padrão Brasil (DD/MM/AAAA e HH:MM).');
  }
  const dt = new Date(dateParts.year, dateParts.month - 1, dateParts.day, hours, minutes, 0, 0);
  if (Number.isNaN(dt.getTime())) {
    throw new Error('Informe data e hora válidas no padrão Brasil (DD/MM/AAAA e HH:MM).');
  }
  return dt.toISOString();
}

export function formatDateTimeBR(iso: string | null | undefined): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return `${formatDateToBRInput(dt)} ${formatTimeToBRInput(dt)}`;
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
