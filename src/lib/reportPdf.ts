import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatCurrency, formatDateBR, getTodayISO } from './format';
import type { ReportExportParams, ReportViewMode } from './reports';

export interface PdfReportParams extends ReportExportParams {
  memberCount?: number;
}

/**
 * Normalizes strings for jsPDF standard Helvetica WinAnsi encoding:
 * preserves Portuguese accents (À-ÿ), replaces typographic dashes/bullets,
 * and removes emojis or non-Latin1 glyphs so text never renders garbled.
 */
export function sanitizePdfText(value: string | number | null | undefined): string {
  const str = String(value ?? '')
    .replace(/[\u2022\u25CF]/g, '-')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00A0/g, ' ');

  let out = '';
  for (const ch of str) {
    const code = ch.charCodeAt(0);
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) {
      out += ch;
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

function getViewTitle(mode: ReportViewMode): string {
  switch (mode) {
    case 'category':
      return 'Relatório por Categoria';
    case 'description':
      return 'Relatório por Descrição';
    case 'member':
      return 'Relatório por Integrante';
    default:
      return 'Relatório Detalhado';
  }
}

export function buildReportPdfDocument(params: PdfReportParams): jsPDF {
  const {
    workspaceName,
    periodLabel,
    startDate,
    endDate,
    viewMode,
    filter,
    totals,
    groupedRows,
    transactions,
    bankAccounts = [],
    isGroup,
    memberCount = 1,
  } = params;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  // Emerald Header Banner
  doc.setFillColor(5, 150, 105);
  doc.roundedRect(margin, 12, contentWidth, 26, 3, 3, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(sanitizePdfText(`FamiCash - ${getViewTitle(viewMode)}`), margin + 5, 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    sanitizePdfText(`Espaço: ${workspaceName}`),
    margin + 5,
    26
  );
  doc.text(
    sanitizePdfText(`Período: ${periodLabel} (${formatDateBR(startDate)} a ${formatDateBR(endDate)})`),
    margin + 5,
    31.5
  );

  doc.setFontSize(8.5);
  doc.text(
    sanitizePdfText(`Emitido em ${formatDateBR(getTodayISO())}`),
    pageWidth - margin - 5,
    20,
    { align: 'right' }
  );

  let y = 43;

  // Active Filter Line (optional)
  const filterNotes: string[] = [];
  if (filter.type !== 'all') {
    filterNotes.push(filter.type === 'expense' ? 'Somente Despesas' : 'Somente Receitas');
  }
  if (filter.descriptionQuery.trim()) {
    filterNotes.push(`Busca: "${filter.descriptionQuery.trim()}"`);
  }
  if (filter.reconciled !== 'all') {
    filterNotes.push(filter.reconciled === 'reconciled' ? 'Conciliados' : 'Não conciliados');
  }
  if (filterNotes.length > 0) {
    doc.setTextColor(71, 85, 105);
    doc.setFontSize(8.5);
    doc.text(sanitizePdfText(`Filtros aplicados: ${filterNotes.join(' | ')}`), margin, y);
    y += 5;
  }

  // KPI Cards
  const kpiGap = 3;
  const kpiW = (contentWidth - kpiGap * 3) / 4;
  const kpiCards = [
    { label: 'RECEITAS', value: formatCurrency(totals.totalIncome), color: [5, 150, 105] as const },
    { label: 'DESPESAS', value: formatCurrency(totals.totalExpense), color: [225, 29, 72] as const },
    {
      label: 'SALDO DO PERÍODO',
      value: formatCurrency(totals.balance),
      color: totals.balance >= 0 ? ([15, 23, 42] as const) : ([225, 29, 72] as const),
    },
    { label: 'LANÇAMENTOS', value: String(totals.count), color: [51, 65, 85] as const },
  ];

  kpiCards.forEach((card, idx) => {
    const x = margin + idx * (kpiW + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, kpiW, 15, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(sanitizePdfText(card.label), x + 3, y + 5);

    doc.setFontSize(10);
    doc.setTextColor(card.color[0], card.color[1], card.color[2]);
    doc.text(sanitizePdfText(card.value), x + 3, y + 11.5);
  });

  y += 20;

  // Equal Split Notice for Group Events / Families
  if (isGroup && memberCount > 1 && totals.totalExpense > 0) {
    doc.setFillColor(240, 249, 255);
    doc.setDrawColor(186, 230, 253);
    doc.roundedRect(margin, y, contentWidth, 10, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(12, 74, 110);
    doc.text(
      sanitizePdfText(
        `Rateio igual (${memberCount} integrantes): ${formatCurrency(totals.totalExpense / memberCount)} por pessoa`
      ),
      margin + 4,
      y + 6.5
    );
    y += 14;
  }

  // Grouped Summary Table (Category / Description / Member)
  if (viewMode !== 'detailed' && groupedRows.length > 0) {
    const groupCol =
      viewMode === 'category'
        ? 'Categoria'
        : viewMode === 'description'
        ? 'Descrição'
        : 'Integrante';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(sanitizePdfText(`Resumo - ${getViewTitle(viewMode)}`), margin, y);
    y += 3;

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [[sanitizePdfText(groupCol), 'Qtd.', sanitizePdfText('Média'), '%', 'Total (R$)']],
      body: groupedRows.map((row) => [
        sanitizePdfText(row.label),
        String(row.count),
        sanitizePdfText(formatCurrency(row.averageAmount)),
        `${row.percentage.toFixed(1).replace('.', ',')}%`,
        sanitizePdfText(formatCurrency(row.totalAmount)),
      ]),
      styles: {
        font: 'helvetica',
        fontSize: 8.5,
        cellPadding: 2.5,
        textColor: [30, 41, 59],
      },
      headStyles: {
        fillColor: [109, 40, 217],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      columnStyles: {
        1: { halign: 'right', cellWidth: 14 },
        2: { halign: 'right', cellWidth: 28 },
        3: { halign: 'right', cellWidth: 16 },
        4: { halign: 'right', cellWidth: 32, fontStyle: 'bold' },
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
    });

    const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;
    y = (lastY ?? y + 20) + 8;
  }

  // Detailed Transactions Table
  const accountMap = new Map(
    bankAccounts.map((a) => [
      a.id,
      `${a.nickname || a.bank_name}${a.account_number ? ` (${a.account_number})` : ''}`,
    ])
  );

  const sortedTx = [...transactions].sort((a, b) =>
    b.transaction_date.localeCompare(a.transaction_date)
  );

  if (y > pageHeight - 35) {
    doc.addPage();
    y = 18;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(sanitizePdfText(`Lançamentos Incluídos (${sortedTx.length})`), margin, y);
  y += 3;

  const detailHead = isGroup
    ? ['Data', sanitizePdfText('Descrição'), 'Categoria', 'Autor', 'Conta / Banco', 'Valor (R$)']
    : ['Data', sanitizePdfText('Descrição'), 'Categoria', 'Conta / Banco', 'Valor (R$)'];

  const detailBody = sortedTx.map((tx) => {
    const accLabel = tx.bank_account_id
      ? accountMap.get(tx.bank_account_id) ?? tx.bank_name ?? '-'
      : tx.bank_name ?? '-';
    const signedAmount = `${tx.type === 'income' ? '+' : '-'}${formatCurrency(tx.amount)}`;

    if (isGroup) {
      return [
        formatDateBR(tx.transaction_date),
        sanitizePdfText(tx.description),
        sanitizePdfText(tx.category?.name ?? 'Sem categoria'),
        sanitizePdfText(tx.author?.full_name ?? '-'),
        sanitizePdfText(accLabel),
        sanitizePdfText(signedAmount),
      ];
    }
    return [
      formatDateBR(tx.transaction_date),
      sanitizePdfText(tx.description),
      sanitizePdfText(tx.category?.name ?? 'Sem categoria'),
      sanitizePdfText(accLabel),
      sanitizePdfText(signedAmount),
    ];
  });

  const amountColIndex = isGroup ? 5 : 4;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [detailHead],
    body: detailBody.length > 0 ? detailBody : [['-', sanitizePdfText('Nenhum lançamento encontrado'), '', '', ...(isGroup ? [''] : []), '']],
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 2.2,
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { cellWidth: 21 },
      [amountColIndex]: { halign: 'right', cellWidth: 28, fontStyle: 'bold' },
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === amountColIndex) {
        const raw = String(data.cell.raw ?? '');
        if (raw.startsWith('+')) {
          data.cell.styles.textColor = [5, 150, 105];
        } else if (raw.startsWith('-')) {
          data.cell.styles.textColor = [225, 29, 72];
        }
      }
    },
  });

  // Page Footer on all pages
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      sanitizePdfText(`FamiCash - Controle Financeiro Pessoal, Familiar e de Grupos • Página ${i} de ${totalPages}`),
      pageWidth / 2,
      pageHeight - 8,
      { align: 'center' }
    );
  }

  return doc;
}

export function downloadReportPdf(params: PdfReportParams): void {
  const doc = buildReportPdfDocument(params);
  doc.save(`famicash-relatorio-${params.startDate}-a-${params.endDate}.pdf`);
}
