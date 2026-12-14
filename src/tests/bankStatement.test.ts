import { describe, expect, it } from 'vitest';
import parseStatementPhp from '../../public/api/parse-statement.php?raw';
import {
  computeReconciliationSummary,
  decodeStatementBuffer,
  matchBankAccount,
  parseCsvStatement,
  parseOfxStatement,
  reconcileStatementEntries,
  suggestCategoryForDescription,
} from '../lib/bankStatement';
import type { BankAccount, Category, TransactionWithRelations } from '../types/database';

const CATEGORIES: Category[] = [
  { id: 'c-bills', group_id: null, user_id: null, name: 'Contas Fixas', type: 'expense', icon: 'zap' },
  { id: 'c-market', group_id: null, user_id: null, name: 'Supermercado', type: 'expense', icon: 'shopping-cart' },
  { id: 'c-food', group_id: null, user_id: null, name: 'Alimentação', type: 'expense', icon: 'utensils' },
  { id: 'c-trans', group_id: null, user_id: null, name: 'Transporte', type: 'expense', icon: 'car' },
  { id: 'c-health', group_id: null, user_id: null, name: 'Saúde', type: 'expense', icon: 'heart-pulse' },
  { id: 'c-other', group_id: null, user_id: null, name: 'Outros', type: 'expense', icon: 'tag' },
  { id: 'c-salary', group_id: null, user_id: null, name: 'Salário', type: 'income', icon: 'briefcase' },
  { id: 'c-inc-other', group_id: null, user_id: null, name: 'Outras Receitas', type: 'income', icon: 'plus-circle' },
];

describe('bankStatement parsers, account matcher & reconciliation', () => {
  it('parses Banco do Brasil checking OFX with bank, branch, account and ledger balance', () => {
    const ofx = `OFXHEADER:100
<OFX>
<SIGNONMSGSRSV1><SONRS><FI><ORG>BANCO DO BRASIL S.A.</ORG><FID>001</FID></FI></SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<BANKACCTFROM><BANKID>001</BANKID><BRANCHID>1234-5</BRANCHID><ACCTID>98765-4</ACCTID><ACCTTYPE>CHECKING</ACCTTYPE></BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20261001000000</DTSTART>
<DTEND>20261031000000</DTEND>
<STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20261005120000</DTPOSTED><TRNAMT>4500.00</TRNAMT><FITID>BB001</FITID><MEMO>TED SALARIO EMPRESA</MEMO></STMTTRN>
<STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261011120000</DTPOSTED><TRNAMT>-551.43</TRNAMT><FITID>BB002</FITID><MEMO>CEMIG DISTRIBUICAO SA</MEMO></STMTTRN>
</BANKTRANLIST>
<LEDGERBAL><BALAMT>5148.57</BALAMT><DTASOF>20261031</DTASOF></LEDGERBAL>
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;

    const parsed = parseOfxStatement(ofx, 'Detectar automático', CATEGORIES, 'bb-outubro.ofx');
    expect(parsed.bankName).toBe('Banco do Brasil');
    expect(parsed.accountType).toBe('checking');
    expect(parsed.branch).toBe('1234-5');
    expect(parsed.accountNumber).toBe('98765-4');
    expect(parsed.totalIncome).toBe(4500);
    expect(parsed.totalExpense).toBe(551.43);
    expect(parsed.closingBalance).toBe(5148.57);
    expect(parsed.openingBalance).toBe(1200);
    expect(parsed.entries).toHaveLength(2);
    expect(parsed.entries[0].category_id).toBe('c-salary');
    expect(parsed.entries[1].category_id).toBe('c-bills');
  });

  it('parses Credit Card OFX (<CCSTMTRS>) masking full card number to last 4 digits', () => {
    const ccOfx = `<OFX>
<CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS>
<CCACCTFROM><ACCTID>5432109876544829</ACCTID></CCACCTFROM>
<BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261010</DTPOSTED><TRNAMT>-180.50</TRNAMT><FITID>CC1</FITID><MEMO>DROGASIL 24H</MEMO></STMTTRN>
</BANKTRANLIST>
<LEDGERBAL><BALAMT>-180.50</BALAMT></LEDGERBAL>
</CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>`;

    const parsed = parseOfxStatement(ccOfx, 'Itaú', CATEGORIES, 'fatura-itau.ofx');
    expect(parsed.bankName).toBe('Itaú');
    expect(parsed.accountType).toBe('credit_card');
    expect(parsed.accountNumber).toBe('4829');
    expect(parsed.closingBalance).toBe(180.5);
    expect(parsed.entries[0].type).toBe('expense');
    expect(parsed.entries[0].category_id).toBe('c-health');
  });

  it('parses Nubank Checking & Nubank Credit Card CSVs accurately', () => {
    const nuChecking = `Data,Valor,Identificador,Descrição
01/10/2026,-609.12,uuid-nu-1,Pagamento Prefeitura Contagem IPTU
05/10/2026,3200.00,uuid-nu-2,Transferência recebida pelo Pix - Salário`;

    const res1 = parseCsvStatement(nuChecking, 'Detectar automático', CATEGORIES, 'NU_94812_OUT.csv');
    expect(res1.bankName).toBe('Nubank');
    expect(res1.accountType).toBe('checking');
    expect(res1.entries).toHaveLength(2);
    expect(res1.entries[0].external_id).toBe('csv_nubank_uuid-nu-1');
    expect(res1.entries[0].type).toBe('expense');
    expect(res1.entries[1].type).toBe('income');

    const nuCard = `date,title,amount
2026-10-08,Supermercado BH,240.80
2026-10-12,Pagamento recebido,-1500.00
2026-10-14,Estorno Uber,-22.50`;

    const res2 = parseCsvStatement(nuCard, 'Detectar automático', CATEGORIES, 'Nubank_2026-10.csv');
    expect(res2.bankName).toBe('Nubank');
    expect(res2.accountType).toBe('credit_card');
    expect(res2.entries).toHaveLength(2);
    expect(res2.entries[0]).toMatchObject({ type: 'expense', amount: 240.8, category_id: 'c-market' });
    expect(res2.entries[1]).toMatchObject({ type: 'income', amount: 22.5 });
  });

  it('parses C6 Bank Checking (split columns + preamble) and C6 Credit Card CSV (final + parcela)', () => {
    const c6Checking = `Extrato Conta Corrente C6 Bank
Agência: 0001
Conta: 778899-0
Data Lançamento;Data Contábil;Título;Descrição;Entrada(R$);Saída(R$);Saldo do Dia(R$)
10/10/2026;10/10/2026;Pix Recebido;PIX DE MARIA;800,00;0,00;1800,00
11/10/2026;11/10/2026;Debito;POSTO IPIRANGA;0,00;250,00;1550,00`;

    const res1 = parseCsvStatement(c6Checking, 'Detectar automático', CATEGORIES, 'extrato-c6.csv');
    expect(res1.bankName).toBe('C6 Bank');
    expect(res1.branch).toBe('0001');
    expect(res1.accountNumber).toBe('778899-0');
    expect(res1.totalIncome).toBe(800);
    expect(res1.totalExpense).toBe(250);
    expect(res1.closingBalance).toBe(1550);
    expect(res1.openingBalance).toBe(1000);

    const c6Card = `Data de Compra;Nome no Cartão;Final do Cartão;Categoria;Descrição;Parcela;Valor (em US$);Cotação (em R$);Valor (em R$)
12/10/2026;EDSON;4829;Lojas;MERCADO LIVRE;3/10;0,00;0,00;199,90
15/10/2026;EDSON;4829;Pagamentos;Inclusão de Pagamento;Única;0,00;0,00;-1200,00`;

    const res2 = parseCsvStatement(c6Card, 'Detectar automático', CATEGORIES, 'Fatura_C6.csv');
    expect(res2.bankName).toBe('C6 Bank');
    expect(res2.accountType).toBe('credit_card');
    expect(res2.accountNumber).toBe('4829');
    expect(res2.entries).toHaveLength(1);
    expect(res2.entries[0].description).toBe('MERCADO LIVRE (3/10)');
    expect(res2.entries[0].amount).toBe(199.9);
  });

  it('skips Saldo Anterior & S A L D O in Banco do Brasil / Itaú CSV while preserving balances', () => {
    const bbCsv = `Data;Histórico;Número do documento;Valor;D/C
01/10/2026;Saldo Anterior;000;1.000,00;C
11/10/2026;Pagto Energia Cemig;123;551,43;D
31/10/2026;S A L D O;000;448,57;C`;

    const parsed = parseCsvStatement(bbCsv, 'Detectar automático', CATEGORIES, 'bb_outubro.csv');
    expect(parsed.bankName).toBe('Banco do Brasil');
    expect(parsed.entries).toHaveLength(1);
    expect(parsed.openingBalance).toBe(1000);
    expect(parsed.closingBalance).toBe(448.57);
    expect(parsed.totalExpense).toBe(551.43);
  });

  it('auto-matches saved BankAccount by account number or credit card last 4 digits', () => {
    const accounts: BankAccount[] = [
      {
        id: 'acc-1',
        user_id: 'u1',
        group_id: null,
        bank_name: 'Nubank',
        account_type: 'checking',
        account_number: '94812-3',
        branch: '0001',
        nickname: 'Nu Conta',
        current_balance: 0,
        credit_limit: 0,
        closing_day: null,
        due_day: null,
        created_at: '',
      },
      {
        id: 'acc-2',
        user_id: 'u1',
        group_id: null,
        bank_name: 'C6 Bank',
        account_type: 'credit_card',
        account_number: '4829',
        branch: '',
        nickname: 'Cartão C6',
        current_balance: 0,
        credit_limit: 5000,
        closing_day: 5,
        due_day: 12,
        created_at: '',
      },
    ];

    const matchedChecking = matchBankAccount(
      {
        bankName: 'Nubank',
        accountType: 'checking',
        accountNumber: '00094812-3',
        branch: '0001',
        fileName: 'a.ofx',
        fileFormat: 'ofx',
        periodStart: null,
        periodEnd: null,
        openingBalance: null,
        closingBalance: null,
        totalIncome: 0,
        totalExpense: 0,
        entries: [],
      },
      accounts
    );
    expect(matchedChecking?.id).toBe('acc-1');

    const matchedCard = matchBankAccount(
      {
        bankName: 'C6 Bank',
        accountType: 'credit_card',
        accountNumber: '4829',
        branch: '',
        fileName: 'b.csv',
        fileFormat: 'csv',
        periodStart: null,
        periodEnd: null,
        openingBalance: null,
        closingBalance: null,
        totalIncome: 0,
        totalExpense: 0,
        entries: [],
      },
      accounts
    );
    expect(matchedCard?.id).toBe('acc-2');
  });

  it('reconciles inflows, outflows, duplicates and unmatched FamiCash items accurately', () => {
    const existing: TransactionWithRelations[] = [
      {
        id: 'tx-cemig',
        user_id: 'u1',
        group_id: 'g1',
        category_id: 'c-bills',
        type: 'expense',
        amount: 551.43,
        description: 'Conta de Energia',
        transaction_date: '2026-10-11',
        external_id: null,
        created_at: '',
      },
      {
        id: 'tx-dup',
        user_id: 'u1',
        group_id: 'g1',
        category_id: 'c-salary',
        type: 'income',
        amount: 4500,
        description: 'Salário já importado',
        transaction_date: '2026-10-05',
        external_id: 'ofx_itau_FIT999',
        created_at: '',
      },
      {
        id: 'tx-cash-only',
        user_id: 'u1',
        group_id: 'g1',
        category_id: 'c-food',
        type: 'expense',
        amount: 35,
        description: 'Feira em dinheiro',
        transaction_date: '2026-10-20',
        external_id: null,
        created_at: '',
      },
    ];

    const statement = parseOfxStatement(
      `<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>
<BANKACCTFROM><BANKID>341</BANKID><ACCTID>55667-8</ACCTID><ACCTTYPE>CHECKING</ACCTTYPE></BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20261001</DTSTART><DTEND>20261031</DTEND>
<STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20261005</DTPOSTED><TRNAMT>4500.00</TRNAMT><FITID>FIT999</FITID><MEMO>SALARIO</MEMO></STMTTRN>
<STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261012</DTPOSTED><TRNAMT>-551.43</TRNAMT><FITID>FIT100</FITID><MEMO>DEBITO CEMIG ENERGIA</MEMO></STMTTRN>
<STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261019</DTPOSTED><TRNAMT>-609.12</TRNAMT><FITID>FIT101</FITID><MEMO>PREFEITURA DE CONTAGEM</MEMO></STMTTRN>
</BANKTRANLIST>
<LEDGERBAL><BALAMT>4339.45</BALAMT></LEDGERBAL>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`,
      'Itaú',
      CATEGORIES
    );

    const { rows, unmatchedExisting } = reconcileStatementEntries(statement, existing);
    expect(rows[0].status).toBe('duplicate');
    expect(rows[0].selected).toBe(false);
    expect(rows[1].status).toBe('matched');
    expect(rows[1].matchedTransaction?.id).toBe('tx-cemig');
    expect(rows[1].daysDiff).toBe(1);
    expect(rows[2].status).toBe('new');
    expect(rows[2].selected).toBe(true);
    expect(unmatchedExisting.map((t) => t.id)).toEqual(['tx-cash-only']);

    const summary = computeReconciliationSummary(statement, rows, unmatchedExisting, false);
    expect(summary.statementIncome).toBe(4500);
    expect(summary.statementExpense).toBe(1160.55);
    expect(summary.appExpenseAfter).toBe(1195.55); // includes 35 cash-only expense
    expect(summary.expenseDiff).toBe(-35);
    expect(summary.selectedNewCount).toBe(1);
    expect(summary.selectedMatchedCount).toBe(1);
  });

  it('decodes Windows-1252 CSV buffers cleanly and suggests categories', () => {
    const latinBytes = new Uint8Array([0x50, 0xe3, 0x6f]); // "Pão" in windows-1252
    expect(decodeStatementBuffer(latinBytes.buffer)).toBe('Pão');
    expect(suggestCategoryForDescription('IFOOD *RESTAURANTE', 'expense', CATEGORIES)).toBe('c-food');
  });

  it('guarantees unique external_id values when CSV rows repeat the same Identificador', () => {
    const dupIdCsv = `Data,Valor,Identificador,Descrição
10/05/2026,-45.00,DOC-999999,Tarifa pacote A
10/05/2026,-12.50,DOC-999999,Tarifa pacote B
10/05/2026,-45.00,DOC-999999,Tarifa pacote A`;

    const parsed = parseCsvStatement(dupIdCsv, 'Banco', CATEGORIES, 'extrato-repetido.csv');
    expect(parsed.entries).toHaveLength(3);
    const uniqueIds = new Set(parsed.entries.map((e) => e.external_id));
    expect(uniqueIds.size).toBe(3);
  });

  it('disregards all repeated rows when re-importing the same statement (including identical entries on the same day)', () => {
    const csv = `Data;Histórico;Valor
10/11/2026;Pix enviado;-50,00
10/11/2026;Pix enviado;-50,00
11/11/2026;Pix recebido;500,00`;

    const firstPass = parseCsvStatement(csv, 'Inter', CATEGORIES, 'extrato.csv');
    const existing: TransactionWithRelations[] = firstPass.entries.map((e, i) => ({
      id: `tx-${i}`,
      user_id: 'u1',
      group_id: null,
      category_id: e.category_id,
      type: e.type,
      amount: e.amount,
      description: e.description,
      transaction_date: e.transaction_date,
      reconciled: true,
      external_id: e.external_id,
      created_at: '2026-11-12T10:00:00Z',
    }));

    const secondPass = parseCsvStatement(csv, 'Inter', CATEGORIES, 'extrato.csv');
    const { rows } = reconcileStatementEntries(secondPass, existing);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.status === 'duplicate' && !r.selected)).toBe(true);
  });

  it('disregards overlapping already-reconciled rows even with a different bank name / external_id', () => {
    const csvInter = `Data;Histórico;Valor
10/11/2026;Compra no débito;-48,29
15/11/2026;Pix recebido;300,00`;

    const importedFirst = parseCsvStatement(csvInter, 'Banco', CATEGORIES, 'extrato1.csv');
    const existing: TransactionWithRelations[] = [
      {
        id: 'tx-old-1',
        user_id: 'u1',
        group_id: null,
        category_id: 'c-other',
        type: 'expense',
        amount: 48.29,
        description: 'Compra no débito',
        transaction_date: '2026-11-10',
        reconciled: true,
        external_id: importedFirst.entries[0].external_id,
        created_at: '2026-11-12T10:00:00Z',
      },
    ];

    const reimportedWithNewBankName = parseCsvStatement(csvInter, 'Inter', CATEGORIES, 'extrato2.csv');
    expect(reimportedWithNewBankName.entries[0].external_id).not.toBe(
      importedFirst.entries[0].external_id
    );

    const { rows } = reconcileStatementEntries(reimportedWithNewBankName, existing);
    expect(rows[0].status).toBe('duplicate');
    expect(rows[0].selected).toBe(false);
    expect(rows[1].status).toBe('new');
    expect(rows[1].selected).toBe(true);
  });

  it('preserves multiplicity: 2 existing identical rows + 3 identical rows in new statement yields 2 duplicate and 1 new', () => {
    const csvThreeSame = `Data;Histórico;Valor
20/11/2026;Cafe Expresso;-8,50
20/11/2026;Cafe Expresso;-8,50
20/11/2026;Cafe Expresso;-8,50`;

    const parsed = parseCsvStatement(csvThreeSame, 'Itaú', CATEGORIES, 'extrato3.csv');
    const existingTwo: TransactionWithRelations[] = [
      {
        id: 'tx-m1',
        user_id: 'u1',
        group_id: null,
        category_id: 'c-food',
        type: 'expense',
        amount: 8.5,
        description: 'Cafe Expresso',
        transaction_date: '2026-11-20',
        reconciled: true,
        external_id: null,
        created_at: '2026-11-21T10:00:00Z',
      },
      {
        id: 'tx-m2',
        user_id: 'u1',
        group_id: null,
        category_id: 'c-food',
        type: 'expense',
        amount: 8.5,
        description: 'Cafe Expresso',
        transaction_date: '2026-11-20',
        reconciled: true,
        external_id: null,
        created_at: '2026-11-21T10:01:00Z',
      },
    ];

    const { rows } = reconcileStatementEntries(parsed, existingTwo);
    const dupCount = rows.filter((r) => r.status === 'duplicate' && !r.selected).length;
    const newCount = rows.filter((r) => r.status === 'new' && r.selected).length;
    expect(dupCount).toBe(2);
    expect(newCount).toBe(1);
  });

  it('extracts counterparty name, CPF/CNPJ, counterparty bank, payment method and full details from Nubank OFX without 80-char truncation', () => {
    const nubankOfx = `<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<BANKACCTFROM><BANKID>260</BANKID><BRANCHID>0001</BRANCHID><ACCTID>94812-3</ACCTID><ACCTTYPE>CHECKING</ACCTTYPE></BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
  <TRNTYPE>DEBIT</TRNTYPE>
  <DTPOSTED>20261210120000</DTPOSTED>
  <TRNAMT>-350.00</TRNAMT>
  <FITID>NU-PIX-9988</FITID>
  <MEMO>Transferência enviada pelo Pix - MARIA APARECIDA DA SILVA - •••.456.789-•• - ITAÚ UNIBANCO S.A. Ag 0412 CC 98765-4</MEMO>
</STMTTRN>
</BANKTRANLIST>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

    const parsed = parseOfxStatement(nubankOfx, 'Detectar automático', CATEGORIES, 'nubank-dez.ofx');
    expect(parsed.entries).toHaveLength(1);
    const e = parsed.entries[0];
    expect(e.counterparty_name).toBe('MARIA APARECIDA DA SILVA');
    expect(e.counterparty_document).toBe('•••.456.789-••');
    expect(e.counterparty_bank).toBe('Itaú');
    expect(e.payment_method).toBe('Pix');
    expect(e.description).toContain('MARIA APARECIDA DA SILVA');
    expect(e.description.length).toBeGreaterThan(80);
    expect(e.statement_details).toContain('ITAÚ UNIBANCO S.A.');
  });

  it('extracts structured counterparty columns from CSV and enriches generic descriptions', () => {
    const detailedCsv = `Data;Operação;Favorecido;CPF/CNPJ Destinatário;Banco Destino;Detalhes;Valor
14/12/2026;Transferência enviada pelo Pix;João Pedro Costa Lima;123.456.789-00;Banco do Brasil;Aluguel sala comercial;-1850,00`;

    const parsed = parseCsvStatement(detailedCsv, 'Inter', CATEGORIES, 'extrato-detalhado.csv');
    expect(parsed.entries).toHaveLength(1);
    const e = parsed.entries[0];
    expect(e.counterparty_name).toBe('João Pedro Costa Lima');
    expect(e.counterparty_document).toBe('123.456.789-00');
    expect(e.counterparty_bank).toBe('Banco do Brasil');
    expect(e.payment_method).toBe('Pix');
    expect(e.description).toContain('João Pedro Costa Lima');
    expect(e.statement_details).toContain('Aluguel sala comercial');
  });

  it('includes structured counterparty fields and security headers in parse-statement.php', () => {
    expect(parseStatementPhp).toContain('counterparty_name');
    expect(parseStatementPhp).toContain('counterparty_document');
    expect(parseStatementPhp).toContain('counterparty_bank');
    expect(parseStatementPhp).toContain('payment_method');
    expect(parseStatementPhp).toContain('statement_details');
    expect(parseStatementPhp).toContain('x-goog-api-key');
    expect(parseStatementPhp).toContain('userHasActiveProAccess');
    expect(parseStatementPhp).toContain('PRESERVE sinal negativo');
    expect(parseStatementPhp).toContain('cheque\\s+especial');
  });

  it('classifies positive-amount OFX DEBIT transactions as expense and skips SALDO ANTERIOR rows', () => {
    const ofxWithUnsignedDebit = `<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<BANKACCTFROM><BANKID>341</BANKID><ACCTID>11223-4</ACCTID><ACCTTYPE>CHECKING</ACCTTYPE></BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
  <TRNTYPE>CREDIT</TRNTYPE>
  <DTPOSTED>20261201</DTPOSTED>
  <TRNAMT>900.00</TRNAMT>
  <FITID>BAL-0</FITID>
  <MEMO>SALDO ANTERIOR</MEMO>
</STMTTRN>
<STMTTRN>
  <TRNTYPE>DEBIT</TRNTYPE>
  <DTPOSTED>20261205</DTPOSTED>
  <TRNAMT>250.00</TRNAMT>
  <FITID>DEB-UNSIGNED-1</FITID>
  <MEMO>Pix enviado - Padaria Central</MEMO>
</STMTTRN>
<STMTTRN>
  <TRNTYPE>CREDIT</TRNTYPE>
  <DTPOSTED>20261206</DTPOSTED>
  <TRNAMT>1200.00</TRNAMT>
  <FITID>CRED-1</FITID>
  <MEMO>Salário Recebido</MEMO>
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL><BALAMT>1850.00</BALAMT></LEDGERBAL>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

    const parsed = parseOfxStatement(ofxWithUnsignedDebit, 'Itaú', CATEGORIES, 'itau-unsigned.ofx');
    expect(parsed.openingBalance).toBe(900);
    expect(parsed.closingBalance).toBe(1850);
    expect(parsed.entries).toHaveLength(2);
    expect(parsed.entries[0].type).toBe('expense');
    expect(parsed.entries[0].amount).toBe(250);
    expect(parsed.entries[1].type).toBe('income');
    expect(parsed.entries[1].amount).toBe(1200);
    expect(parsed.totalIncome).toBe(1200);
    expect(parsed.totalExpense).toBe(250);
  });

  it('keeps latest closingBalance on reverse-chronological CSV, ignores Total de saídas footer, and avoids openingBalance double counting', () => {
    const reverseCsv = `Data;Tipo;Descrição;Valor;Saldo
12/12/2026;D;Compra Supermercado;-200,00;-150,00
10/12/2026;C;Pix recebido - Cliente;500,00;50,00
;Total de saídas;Total de saídas;-200,00;`;

    const parsed = parseCsvStatement(reverseCsv, 'Bradesco', CATEGORIES, 'bradesco-rev.csv');
    expect(parsed.entries).toHaveLength(2);
    expect(parsed.entries[0].type).toBe('expense');
    expect(parsed.entries[1].type).toBe('income');
    expect(parsed.closingBalance).toBe(-150);
    expect(parsed.openingBalance).toBe(-450); // -150 - (500 - 200) = -450

    const { rows, unmatchedExisting } = reconcileStatementEntries(parsed, []);
    const summary = computeReconciliationSummary(parsed, rows, unmatchedExisting, true);
    expect(summary.appIncomeAfter).toBe(500);
    expect(summary.appExpenseAfter).toBe(200);
    expect(summary.incomeDiff).toBe(0);
    expect(summary.netDiff).toBe(0);
    expect(summary.projectedClosingBalance).toBe(-150);
  });
});
