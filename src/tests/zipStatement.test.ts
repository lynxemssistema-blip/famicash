import { BlobReader, BlobWriter, TextReader, ZipWriter, configure } from '@zip.js/zip.js';
import { describe, expect, it } from 'vitest';
import { parseCsvStatement } from '../lib/bankStatement';
import {
  ZipPasswordError,
  extractStatementFromZip,
  inferBankHintFromArchiveName,
  inspectZipStatementArchive,
  isSupportedStatementEntryName,
  isZipFile,
} from '../lib/zipStatement';
import type { Category } from '../types/database';

configure({ useWebWorkers: false });

const CATEGORIES: Category[] = [
  { id: 'c-food', group_id: null, user_id: null, name: 'Alimentação', type: 'expense', icon: 'utensils' },
  { id: 'c-market', group_id: null, user_id: null, name: 'Supermercado', type: 'expense', icon: 'shopping-cart' },
  { id: 'c-other', group_id: null, user_id: null, name: 'Outros', type: 'expense', icon: 'tag' },
  { id: 'c-inc', group_id: null, user_id: null, name: 'Outras Receitas', type: 'income', icon: 'plus-circle' },
];

async function createZipBlob(
  entries: Array<{ name: string; content: string; password?: string; zipCrypto?: boolean }>
): Promise<Blob> {
  const writer = new ZipWriter(new BlobWriter('application/zip'));
  for (const entry of entries) {
    await writer.add(entry.name, new TextReader(entry.content), {
      ...(entry.password ? { password: entry.password, zipCrypto: Boolean(entry.zipCrypto) } : {}),
    });
  }
  return writer.close();
}

describe('zipStatement decompression, password support & bank inference', () => {
  it('identifies zip archives and filters out macOS metadata or unsupported files', () => {
    expect(isZipFile({ name: 'extrato_c6.zip', type: '' })).toBe(true);
    expect(isZipFile({ name: 'extrato.csv', type: 'text/csv' })).toBe(false);
    expect(isSupportedStatementEntryName('extrato.csv')).toBe(true);
    expect(isSupportedStatementEntryName('pasta/fatura.pdf')).toBe(true);
    expect(isSupportedStatementEntryName('__MACOSX/._extrato.csv')).toBe(false);
    expect(isSupportedStatementEntryName('LEIAME.html')).toBe(false);
  });

  it('infers bank name from archive filename only when auto-detect is active', () => {
    expect(inferBankHintFromArchiveName('Extrato_C6_Bank_2026.zip', 'Detectar automático')).toBe('C6 Bank');
    expect(inferBankHintFromArchiveName('XP_2026_11.zip', 'Detectar automático')).toBe('XP');
    expect(inferBankHintFromArchiveName('Extrato_C6.zip', 'Inter')).toBe('Inter');
  });

  it('extracts unencrypted ZIP statement and parses CSV transactions cleanly', async () => {
    const csv = `Data;Histórico;Valor
10/11/2026;Supermercado Extra;-120,50
12/11/2026;Pix recebido;500,00`;
    const blob = await createZipBlob([{ name: 'extrato.csv', content: csv }]);

    const inspection = await inspectZipStatementArchive(
      Object.assign(blob, { name: 'extrato_inter.zip' })
    );
    expect(inspection.requiresPassword).toBe(false);
    expect(inspection.entries).toHaveLength(1);

    const extractedFile = await extractStatementFromZip(blob, inspection.entries[0].filename);
    expect(extractedFile.name).toBe('extrato.csv');

    const hint = inferBankHintFromArchiveName('extrato_inter.zip', 'Detectar automático');
    const parsed = parseCsvStatement(await extractedFile.text(), hint, CATEGORIES, extractedFile.name);
    expect(parsed.bankName).toBe('Inter');
    expect(parsed.entries).toHaveLength(2);
    expect(parsed.totalExpense).toBe(120.5);
    expect(parsed.totalIncome).toBe(500);
  });

  it('handles password-protected ZIP (AES & ZipCrypto) for C6 Bank: rejects wrong password and succeeds with right password', async () => {
    const c6Csv = `Data de Compra;Nome no Cartão;Final do Cartão;Categoria;Descrição;Parcela;Valor (em US$);Cotação (em R$);Valor (em R$)
14/11/2026;EDSON;4829;Restaurante;IFOOD *PIZZARIA;Única;0,00;0,00;79,90`;

    for (const zipCrypto of [false, true]) {
      const zipBlob = await createZipBlob([
        { name: 'Fatura_C6_Nov.csv', content: c6Csv, password: '123456', zipCrypto },
      ]);

      const inspection = await inspectZipStatementArchive(zipBlob);
      expect(inspection.requiresPassword).toBe(true);
      expect(inspection.entries[0].encrypted).toBe(true);

      await expect(
        extractStatementFromZip(zipBlob, inspection.entries[0].filename, '')
      ).rejects.toBeInstanceOf(ZipPasswordError);

      await expect(
        extractStatementFromZip(zipBlob, inspection.entries[0].filename, 'errada')
      ).rejects.toBeInstanceOf(ZipPasswordError);

      const extracted = await extractStatementFromZip(
        zipBlob,
        inspection.entries[0].filename,
        '123456'
      );
      const parsed = parseCsvStatement(await extracted.text(), 'Detectar automático', CATEGORIES, extracted.name);
      expect(parsed.bankName).toBe('C6 Bank');
      expect(parsed.accountType).toBe('credit_card');
      expect(parsed.accountNumber).toBe('4829');
      expect(parsed.entries).toHaveLength(1);
      expect(parsed.entries[0].amount).toBe(79.9);
      expect(parsed.entries[0].category_id).toBe('c-food');
    }
  });

  it('filters valid statement entries in multi-file ZIP and errors cleanly if none are supported', async () => {
    const multiZip = await createZipBlob([
      { name: '__MACOSX/._conta.csv', content: 'junk' },
      { name: 'aviso.pdf.txt', content: 'Data;Descrição;Valor\n01/11/2026;Teste;-10,00' },
      { name: 'leia-me.md', content: '# Banco' },
    ]);
    const info = await inspectZipStatementArchive(multiZip);
    expect(info.entries.map((e) => e.displayName)).toEqual(['aviso.pdf.txt']);

    const invalidZip = await createZipBlob([
      { name: 'comprovante.png', content: 'binary' },
      { name: 'leia-me.html', content: '<html/>' },
    ]);
    await expect(inspectZipStatementArchive(invalidZip)).rejects.toThrow(/Nenhum extrato compatível/);

    // Sanity check reader import compiles cleanly
    expect(BlobReader).toBeDefined();
  });
});
