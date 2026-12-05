import type { StatementFileFormat } from '../types/database';

export type ZipStatementExtension = StatementFileFormat | 'txt';

export interface ZipStatementEntryInfo {
  filename: string;
  displayName: string;
  format: ZipStatementExtension;
  size: number;
  encrypted: boolean;
}

export interface ZipInspectionResult {
  archiveName: string;
  entries: ZipStatementEntryInfo[];
  requiresPassword: boolean;
}

export class ZipPasswordError extends Error {
  code: 'PASSWORD_REQUIRED' | 'INVALID_PASSWORD';

  constructor(code: 'PASSWORD_REQUIRED' | 'INVALID_PASSWORD', message: string) {
    super(message);
    this.name = 'ZipPasswordError';
    this.code = code;
  }
}

function normalizeArchiveText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function isZipFile(file: { name: string; type?: string }): boolean {
  const lower = (file.name || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();
  return (
    lower.endsWith('.zip') ||
    mime === 'application/zip' ||
    mime === 'application/x-zip-compressed' ||
    mime === 'multipart/x-zip'
  );
}

export function isSupportedStatementEntryName(filename: string): boolean {
  const clean = filename.replace(/\\/g, '/').trim();
  if (!clean || clean.endsWith('/')) return false;
  const segments = clean.split('/').filter(Boolean);
  if (segments.length === 0) return false;
  if (segments[0] === '__MACOSX') return false;
  const base = segments[segments.length - 1];
  if (base.startsWith('._') || base.startsWith('.')) return false;

  const lower = base.toLowerCase();
  return (
    lower.endsWith('.csv') ||
    lower.endsWith('.ofx') ||
    lower.endsWith('.qfx') ||
    lower.endsWith('.txt') ||
    lower.endsWith('.pdf')
  );
}

function detectEntryFormat(filename: string): ZipStatementExtension {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.ofx') || lower.endsWith('.qfx')) return 'ofx';
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.txt')) return 'txt';
  return 'csv';
}

function mimeTypeForEntry(filename: string): string {
  const format = detectEntryFormat(filename);
  if (format === 'pdf') return 'application/pdf';
  if (format === 'ofx') return 'application/x-ofx';
  if (format === 'txt') return 'text/plain;charset=utf-8';
  return 'text/csv;charset=utf-8';
}

export function inferBankHintFromArchiveName(archiveName: string, currentHint: string): string {
  if (currentHint && currentHint !== 'Detectar automático') {
    return currentHint;
  }
  const n = normalizeArchiveText(archiveName);
  if (n.includes('c6')) return 'C6 Bank';
  if (n.includes('nubank') || /(^|[^a-z])nu[-_ ]/.test(n)) return 'Nubank';
  if (n.includes('itau') || /(^|[^a-z])iti([-_ ]|$)/.test(n)) return 'Itaú';
  if (n.includes('inter')) return 'Inter';
  if (n.includes('bradesco')) return 'Bradesco';
  if (n.includes('santander')) return 'Santander';
  if (n.includes('caixa') || /(^|[^a-z])cef([-_ ]|$)/.test(n)) return 'Caixa';
  if (n.includes('banco do brasil') || /(^|[^a-z0-9])bb([-_ .]|$)/.test(n)) {
    return 'Banco do Brasil';
  }
  if (/(^|[^a-z])xp([-_ ]|invest|$)/.test(n)) return 'XP';
  if (n.includes('btg')) return 'BTG Pactual';
  if (n.includes('sicredi')) return 'Sicredi';
  if (n.includes('sicoob')) return 'Sicoob';
  if (n.includes('mercado pago') || n.includes('mercadopago')) return 'Mercado Pago';
  if (n.includes('pagbank') || n.includes('pagseguro')) return 'PagBank';
  return currentHint || 'Detectar automático';
}

async function loadZipJs() {
  const zip = await import('@zip.js/zip.js');
  zip.configure({ useWebWorkers: false });
  return zip;
}

export async function inspectZipStatementArchive(
  file: Blob & { name?: string }
): Promise<ZipInspectionResult> {
  const zip = await loadZipJs();
  const reader = new zip.ZipReader(new zip.BlobReader(file));

  try {
    const rawEntries = await reader.getEntries();
    const statementEntries: ZipStatementEntryInfo[] = rawEntries
      .filter((entry) => !entry.directory && isSupportedStatementEntryName(entry.filename))
      .map((entry) => {
        const clean = entry.filename.replace(/\\/g, '/');
        const displayName = clean.split('/').filter(Boolean).pop() ?? clean;
        return {
          filename: entry.filename,
          displayName,
          format: detectEntryFormat(displayName),
          size: Number(entry.uncompressedSize ?? 0),
          encrypted: Boolean(entry.encrypted),
        };
      });

    if (statementEntries.length === 0) {
      throw new Error(
        'Nenhum extrato compatível (.csv, .ofx, .qfx, .txt ou .pdf) foi encontrado dentro deste arquivo ZIP.'
      );
    }

    return {
      archiveName: file.name || 'extrato.zip',
      entries: statementEntries,
      requiresPassword: statementEntries.some((entry) => entry.encrypted),
    };
  } catch (err) {
    if (err instanceof ZipPasswordError) throw err;
    if (
      err instanceof Error &&
      err.message.includes('Nenhum extrato compatível')
    ) {
      throw err;
    }
    throw new Error(
      'Não foi possível abrir este arquivo ZIP. Verifique se o arquivo foi baixado corretamente do banco.'
    );
  } finally {
    await reader.close();
  }
}

function isZipPasswordFailureMessage(rawMsg: string): boolean {
  const lower = rawMsg.toLowerCase();
  return (
    lower.includes('password') ||
    lower.includes('invalid signature') ||
    lower.includes('invalid checksum') ||
    lower.includes('encrypted') ||
    lower.includes('corrupted') ||
    lower.includes('aes') ||
    lower.includes('decrypt')
  );
}

export async function extractStatementFromZip(
  file: Blob,
  entryFilename: string,
  password?: string
): Promise<File> {
  const zip = await loadZipJs();
  const reader = new zip.ZipReader(new zip.BlobReader(file));

  try {
    const rawEntries = await reader.getEntries();
    const target = rawEntries.find(
      (entry) => !entry.directory && entry.filename === entryFilename
    );

    if (!target || target.directory || typeof target.getData !== 'function') {
      throw new Error('O arquivo selecionado não foi encontrado dentro do ZIP.');
    }

    const cleanPassword = password ?? '';
    if (target.encrypted && cleanPassword.length === 0) {
      throw new ZipPasswordError(
        'PASSWORD_REQUIRED',
        'Este arquivo ZIP está protegido por senha. Digite a senha para descompactar.'
      );
    }

    const mimeType = mimeTypeForEntry(target.filename);
    let extractedBlob: Blob;
    try {
      extractedBlob = await target.getData(
        new zip.BlobWriter(mimeType),
        target.encrypted ? { password: cleanPassword } : undefined
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (target.encrypted || isZipPasswordFailureMessage(msg)) {
        throw new ZipPasswordError(
          'INVALID_PASSWORD',
          'Senha incorreta ou incompatível para este ZIP. Confira a senha do banco (geralmente CPF, dígitos do cartão ou data de nascimento) e tente novamente.'
        );
      }
      throw new Error('Não foi possível extrair o arquivo do ZIP.');
    }

    const cleanName = target.filename.replace(/\\/g, '/').split('/').filter(Boolean).pop() || 'extrato.csv';
    return new File([extractedBlob], cleanName, {
      type: mimeType,
      lastModified: Date.now(),
    });
  } finally {
    await reader.close();
  }
}
