import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Building2,
  Check,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  FileArchive,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Landmark,
  Link2,
  Loader2,
  Lock,
  Sparkles,
  Unlink2,
  Upload,
  User,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  BANK_PRESETS,
  computeReconciliationSummary,
  matchBankAccount,
  reconcileStatementEntries,
  suggestCategoryForDescription,
  type ParsedBankStatement,
  type ReconciliationRow,
} from '../lib/bankStatement';
import {
  extractStatementFromZip,
  inferBankHintFromArchiveName,
  inspectZipStatementArchive,
  isZipFile,
  type ZipInspectionResult,
} from '../lib/zipStatement';
import { formatCurrency, formatDateBR, shiftMonthPeriod } from '../lib/format';
import { parseStatementFile } from '../services/statementService';
import type { BankAccountType, TransactionWithRelations } from '../types/database';
import { BankLogoBadge } from './BankLogoBadge';

interface BankReconciliationModalProps {
  open: boolean;
  onClose: () => void;
}

type ReviewTab = 'new' | 'matched' | 'unmatched_app' | 'duplicate';

function shiftIsoDays(iso: string, deltaDays: number): string {
  const [yStr, mStr, dStr] = iso.slice(0, 10).split('-');
  const utc = Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr) + deltaDays);
  const d = new Date(utc);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate()
  ).padStart(2, '0')}`;
}

export function BankReconciliationModal({ open, onClose }: BankReconciliationModalProps) {
  const {
    mode,
    workspace,
    groups,
    personalAccounts,
    sharedGroups,
    categories,
    bankAccounts,
    bankStatements,
    getTransactionsByDateRange,
    getBalanceBeforeDate,
    applyBankReconciliation,
    showToast,
  } = useApp();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const prevOpenRef = useRef(false);

  const [destination, setDestination] = useState<'personal' | 'group'>(
    workspace.type === 'group' ? 'group' : 'personal'
  );
  const [selectedGroupId, setSelectedGroupId] = useState<string>(
    workspace.type === 'group' ? workspace.group.id : groups[0]?.group.id ?? ''
  );
  const [bankHint, setBankHint] = useState<string>('Detectar automático');

  const [parsing, setParsing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [pendingZip, setPendingZip] = useState<{
    file: File;
    inspection: ZipInspectionResult;
    effectiveHint: string;
  } | null>(null);
  const [selectedZipEntry, setSelectedZipEntry] = useState('');
  const [zipPassword, setZipPassword] = useState('');
  const [showZipPassword, setShowZipPassword] = useState(false);

  const [parsed, setParsed] = useState<ParsedBankStatement | null>(null);
  const [rows, setRows] = useState<ReconciliationRow[]>([]);
  const [unmatchedExisting, setUnmatchedExisting] = useState<TransactionWithRelations[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [autoMatchedAccountId, setAutoMatchedAccountId] = useState<string | null>(null);
  const [autoCreateAccount, setAutoCreateAccount] = useState(true);
  const [detectedBankName, setDetectedBankName] = useState('');
  const [detectedAccountNumber, setDetectedAccountNumber] = useState('');
  const [detectedAccountType, setDetectedAccountType] = useState<BankAccountType>('checking');
  const [includeOpeningBalance, setIncludeOpeningBalance] = useState(false);
  const [priorBalanceBeforePeriod, setPriorBalanceBeforePeriod] = useState<number | null>(null);
  const [activeReviewTab, setActiveReviewTab] = useState<ReviewTab>('new');

  const currentWorkspaceGroupId = workspace.type === 'group' ? workspace.group.id : null;
  const targetGroupId = destination === 'group' ? selectedGroupId || null : null;
  const targetSpaceEntry = groups.find((g) => g.group.id === targetGroupId)?.group;
  const targetGroupName = targetSpaceEntry?.name ?? 'Grupo Familiar';
  const targetIsPrivateSpace = !targetGroupId || targetSpaceEntry?.space_kind === 'personal';

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setDestination(workspace.type === 'group' ? 'group' : 'personal');
      setSelectedGroupId(
        workspace.type === 'group' ? workspace.group.id : groups[0]?.group.id ?? ''
      );
    }
    prevOpenRef.current = open;
  }, [open, workspace, groups]);

  const targetCategories = useMemo(
    () =>
      targetGroupId === currentWorkspaceGroupId
        ? categories
        : categories.filter((c) => c.group_id === null && c.user_id === null),
    [targetGroupId, currentWorkspaceGroupId, categories]
  );

  const availableAccounts = useMemo(
    () => (targetGroupId === currentWorkspaceGroupId ? bankAccounts : []),
    [targetGroupId, currentWorkspaceGroupId, bankAccounts]
  );

  const summary = useMemo(() => {
    if (!parsed) return null;
    return computeReconciliationSummary(parsed, rows, unmatchedExisting, includeOpeningBalance);
  }, [parsed, rows, unmatchedExisting, includeOpeningBalance]);

  if (!open) return null;

  function resetToUpload() {
    setParsed(null);
    setRows([]);
    setUnmatchedExisting([]);
    setPendingZip(null);
    setSelectedZipEntry('');
    setZipPassword('');
    setShowZipPassword(false);
    setSelectedAccountId('');
    setAutoMatchedAccountId(null);
    setAutoCreateAccount(true);
    setDetectedBankName('');
    setIncludeOpeningBalance(false);
    setPriorBalanceBeforePeriod(null);
    setErrorMsg(null);
    setActiveReviewTab('new');
  }

  function handleClose() {
    if (parsing || applying) return;
    resetToUpload();
    onClose();
  }

  async function processStatementFile(file: File, overrideBankHint?: string) {
    const statement = await parseStatementFile({
      file,
      bankHint: overrideBankHint ?? bankHint,
      categories: targetCategories,
      mode,
    });

    // Compute true min/max across all entries (handles reverse-ordered statements)
    let minDate = statement.periodStart ?? '';
    let maxDate = statement.periodEnd ?? '';
    for (const entry of statement.entries) {
      const d = entry.transaction_date.slice(0, 10);
      if (!minDate || d < minDate) minDate = d;
      if (!maxDate || d > maxDate) maxDate = d;
    }
    if (!minDate) minDate = '2026-01-01';
    if (!maxDate) maxDate = minDate;
    const startPad = shiftIsoDays(minDate, -4);
    const endPad = shiftIsoDays(maxDate, 4);

    const [existing, priorBal] = await Promise.all([
      getTransactionsByDateRange(targetGroupId, startPad, endPad),
      getBalanceBeforeDate(targetGroupId, minDate),
    ]);
    const { rows: reconciledRows, unmatchedExisting: unmatched } = reconcileStatementEntries(
      statement,
      existing
    );

    const matchedAcc = matchBankAccount(statement, availableAccounts);

    setPendingZip(null);
    setZipPassword('');
    setSelectedZipEntry('');
    setShowZipPassword(false);
    setParsed(statement);
    setRows(reconciledRows);
    setUnmatchedExisting(unmatched);
    setDetectedBankName(matchedAcc?.bank_name || statement.bankName);
    setDetectedAccountType(statement.accountType);
    setDetectedAccountNumber(statement.accountNumber);
    setSelectedAccountId(matchedAcc?.id ?? '');
    setAutoMatchedAccountId(matchedAcc?.id ?? null);
    setAutoCreateAccount(!matchedAcc);
    setIncludeOpeningBalance(false);
    setPriorBalanceBeforePeriod(priorBal);

    const newCount = reconciledRows.filter((r) => r.status === 'new').length;
    const matchedCount = reconciledRows.filter((r) => r.status === 'matched').length;
    setActiveReviewTab(newCount > 0 ? 'new' : matchedCount > 0 ? 'matched' : 'duplicate');
  }

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (destination === 'group' && !targetGroupId) {
      setErrorMsg('Selecione um grupo familiar antes de enviar o extrato.');
      return;
    }

    setParsing(true);
    setErrorMsg(null);
    try {
      if (isZipFile(file)) {
        const inspection = await inspectZipStatementArchive(file);
        const effectiveHint = inferBankHintFromArchiveName(file.name, bankHint);

        if (inspection.entries.length === 1 && !inspection.entries[0].encrypted) {
          const extracted = await extractStatementFromZip(file, inspection.entries[0].filename);
          await processStatementFile(extracted, effectiveHint);
          return;
        }

        setPendingZip({ file, inspection, effectiveHint });
        setSelectedZipEntry(inspection.entries[0].filename);
        setZipPassword('');
        setShowZipPassword(false);
        return;
      }

      await processStatementFile(file);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível processar este extrato.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setParsing(false);
    }
  }

  async function handleUnlockAndParseZip() {
    if (!pendingZip || !selectedZipEntry) return;
    const entryMeta = pendingZip.inspection.entries.find((e) => e.filename === selectedZipEntry);
    if (entryMeta?.encrypted && !zipPassword.trim()) {
      setErrorMsg('Digite a senha do arquivo ZIP para continuar.');
      return;
    }

    setParsing(true);
    setErrorMsg(null);
    try {
      const extracted = await extractStatementFromZip(
        pendingZip.file,
        selectedZipEntry,
        entryMeta?.encrypted ? zipPassword : undefined
      );
      await processStatementFile(extracted, pendingZip.effectiveHint);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível descompactar este ZIP.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setParsing(false);
    }
  }

  function toggleRowSelected(tempId: string) {
    setRows((prev) =>
      prev.map((r) => (r.entry.tempId === tempId ? { ...r, selected: !r.selected } : r))
    );
  }

  function selectAllNew(selected: boolean) {
    setRows((prev) =>
      prev.map((r) => (r.status === 'new' ? { ...r, selected } : r))
    );
  }

  function updateEntryField(
    tempId: string,
    field: 'description' | 'category_id' | 'counterparty_name',
    value: string
  ) {
    setRows((prev) =>
      prev.map((r) =>
        r.entry.tempId === tempId ? { ...r, entry: { ...r.entry, [field]: value } } : r
      )
    );
  }

  function toggleEntryType(tempId: string) {
    const nextRows = rows.map((r) => {
      if (r.entry.tempId !== tempId) return r;
      const nextType: 'income' | 'expense' = r.entry.type === 'income' ? 'expense' : 'income';
      const suggestedCategory = suggestCategoryForDescription(
        [r.entry.description, r.entry.counterparty_name, r.entry.statement_details]
          .filter(Boolean)
          .join(' '),
        nextType,
        targetCategories
      );
      return {
        ...r,
        entry: {
          ...r.entry,
          type: nextType,
          category_id: suggestedCategory || r.entry.category_id,
        },
      };
    });
    setRows(nextRows);
    setParsed((prev) => {
      if (!prev) return prev;
      let totalIncome = 0;
      let totalExpense = 0;
      for (const row of nextRows) {
        if (row.entry.type === 'income') totalIncome += row.entry.amount;
        else totalExpense += row.entry.amount;
      }
      return {
        ...prev,
        totalIncome: Math.round(totalIncome * 100) / 100,
        totalExpense: Math.round(totalExpense * 100) / 100,
      };
    });
  }

  function linkNewToExisting(tempId: string, existingTxId: string) {
    const targetTx = unmatchedExisting.find((t) => t.id === existingTxId);
    if (!targetTx) return;
    setRows((prev) =>
      prev.map((r) =>
        r.entry.tempId === tempId
          ? {
              ...r,
              status: 'matched',
              selected: true,
              matchedTransaction: targetTx,
              daysDiff: 0,
            }
          : r
      )
    );
    setUnmatchedExisting((prev) => prev.filter((t) => t.id !== existingTxId));
  }

  function unlinkMatchedRow(tempId: string) {
    const row = rows.find((r) => r.entry.tempId === tempId);
    const tx = row?.matchedTransaction;
    setRows((prev) =>
      prev.map((r) =>
        r.entry.tempId === tempId
          ? { ...r, status: 'new', selected: true, matchedTransaction: null, daysDiff: undefined }
          : r
      )
    );
    if (tx) {
      setUnmatchedExisting((prev) => [tx, ...prev]);
    }
  }

  async function handleConfirmReconciliation() {
    if (!parsed || !summary) return;
    const selectedNew = rows.filter((r) => r.status === 'new' && r.selected).map((r) => r.entry);
    const matchedUpdates = rows
      .filter((r) => r.status === 'matched' && r.selected && r.matchedTransaction)
      .map((r) => ({
        id: r.matchedTransaction!.id,
        externalId: r.entry.external_id,
        counterpartyName: r.entry.counterparty_name ?? null,
        counterpartyDocument: r.entry.counterparty_document ?? null,
        counterpartyBank: r.entry.counterparty_bank ?? null,
        paymentMethod: r.entry.payment_method ?? null,
        statementDetails: r.entry.statement_details ?? null,
      }));

    if (
      selectedNew.length === 0 &&
      matchedUpdates.length === 0 &&
      !(includeOpeningBalance && parsed.openingBalance)
    ) {
      setErrorMsg('Selecione ao menos 1 lançamento novo ou conciliado para aplicar.');
      return;
    }

    setApplying(true);
    setErrorMsg(null);
    const resolvedBankName = detectedBankName.trim() || parsed.bankName;
    try {
      await applyBankReconciliation({
        groupId: targetGroupId,
        bankName: resolvedBankName,
        accountType: detectedAccountType,
        accountNumber: detectedAccountNumber,
        branch: parsed.branch,
        autoCreateAccount: !selectedAccountId && autoCreateAccount,
        bankAccountId: selectedAccountId || null,
        fileName: parsed.fileName,
        fileFormat: parsed.fileFormat,
        periodStart: parsed.periodStart,
        periodEnd: parsed.periodEnd,
        openingBalance: parsed.openingBalance,
        closingBalance: parsed.closingBalance,
        totalIncome: parsed.totalIncome,
        totalExpense: parsed.totalExpense,
        includeOpeningBalance,
        newEntries: selectedNew,
        matchedUpdates,
      });
      resetToUpload();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao aplicar conciliação.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setApplying(false);
    }
  }

  const newRows = rows.filter((r) => r.status === 'new');
  const matchedRows = rows.filter((r) => r.status === 'matched');
  const duplicateRows = rows.filter((r) => r.status === 'duplicate');
  const allNewSelected = newRows.length > 0 && newRows.every((r) => r.selected);
  const resolvedBankName = parsed ? detectedBankName.trim() || parsed.bankName : '';
  const allDuplicatesOnly =
    Boolean(parsed) &&
    newRows.length === 0 &&
    matchedRows.length === 0 &&
    duplicateRows.length > 0 &&
    !(includeOpeningBalance && parsed?.openingBalance);

  // Suggest month 10 hint when needed
  const prevMonth = shiftMonthPeriod({ year: new Date().getFullYear(), month: new Date().getMonth() + 1 }, -2);
  void prevMonth;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs">
      <div className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[94dvh] flex flex-col overflow-hidden">
        {/* 1. Sticky Header */}
        <div className="shrink-0 flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0">
              <Landmark className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">
                {parsed ? `Conciliação — ${resolvedBankName}` : 'Importar Extrato e Fatura'}
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                {parsed
                  ? `${parsed.accountType === 'credit_card' ? 'Fatura de Cartão' : 'Extrato Bancário'} • ${parsed.entries.length} movimentações lidas`
                  : 'Nubank, C6 Bank, Itaú, Banco do Brasil e outros • OFX, CSV, PDF ou ZIP'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Fechar conciliação"
            className="p-2 rounded-full bg-slate-100 text-slate-500 hover:text-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 2. Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {!parsed ? (
            <>
              {/* Workspace Destination */}
              <div className="space-y-2">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Conciliar em qual espaço?
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDestination('personal')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                      destination === 'personal'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Minha Conta</span>
                  </button>
                  <button
                    type="button"
                    disabled={groups.length === 0}
                    onClick={() => {
                      setDestination('group');
                      if (!selectedGroupId && groups[0]?.group.id) {
                        setSelectedGroupId(groups[0].group.id);
                      }
                    }}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all disabled:opacity-40 ${
                      destination === 'group'
                        ? 'border-sky-600 bg-sky-50 text-sky-800'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>{personalAccounts.length > 0 ? 'Grupo / Conta Extra' : 'Grupo Familiar'}</span>
                  </button>
                </div>

                {destination === 'group' && groups.length > 0 && (
                  <select
                    value={selectedGroupId}
                    onChange={(e) => setSelectedGroupId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-slate-50"
                  >
                    {personalAccounts.map(({ group }) => (
                      <option key={group.id} value={group.id}>
                        Conta Privada: {group.name}
                      </option>
                    ))}
                    {sharedGroups.map(({ group }) => (
                      <option key={group.id} value={group.id}>
                        Grupo: {group.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Bank Hint Pills */}
              <div className="space-y-2">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Instituição (detecta automaticamente ou selecione)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {BANK_PRESETS.map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setBankHint(b)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${
                        bankHint === b
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                </div>
              </div>

              {/* File Drop / Upload Box or ZIP Password / Entry Card */}
              {pendingZip ? (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                        <FileArchive className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          Arquivo ZIP detectado: {pendingZip.inspection.archiveName}
                        </p>
                        <p className="text-[11px] text-slate-600">
                          {pendingZip.inspection.entries.length === 1
                            ? `Extrato interno: ${pendingZip.inspection.entries[0].displayName}`
                            : `${pendingZip.inspection.entries.length} extratos encontrados dentro do ZIP`}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={parsing}
                      onClick={resetToUpload}
                      className="text-[11px] font-semibold text-sky-700 hover:underline shrink-0"
                    >
                      Trocar arquivo
                    </button>
                  </div>

                  {pendingZip.inspection.entries.length > 1 && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Escolha qual arquivo deseja importar
                      </label>
                      <div className="space-y-1.5 max-h-40 overflow-y-auto">
                        {pendingZip.inspection.entries.map((entry) => {
                          const isSelected = selectedZipEntry === entry.filename;
                          return (
                            <button
                              key={entry.filename}
                              type="button"
                              onClick={() => setSelectedZipEntry(entry.filename)}
                              className={`w-full px-3 py-2 rounded-xl border text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                                isSelected
                                  ? 'border-sky-600 bg-white text-slate-900 font-bold'
                                  : 'border-amber-200/80 bg-white/60 text-slate-700 hover:bg-white'
                              }`}
                            >
                              <span className="truncate">{entry.displayName}</span>
                              <span className="inline-flex items-center gap-1.5 shrink-0">
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-bold uppercase text-slate-600">
                                  {entry.format}
                                </span>
                                {entry.encrypted && (
                                  <Lock className="w-3.5 h-3.5 text-amber-600" />
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {(() => {
                    const selectedMeta = pendingZip.inspection.entries.find(
                      (entry) => entry.filename === selectedZipEntry
                    );
                    if (!selectedMeta?.encrypted) return null;
                    return (
                      <div className="space-y-1.5">
                        <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                          <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                          <span>Senha do arquivo ZIP</span>
                        </label>
                        <div className="relative">
                          <input
                            type={showZipPassword ? 'text' : 'password'}
                            value={zipPassword}
                            onChange={(e) => setZipPassword(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleUnlockAndParseZip();
                              }
                            }}
                            placeholder="Digite a senha do extrato compactado"
                            autoFocus
                            className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-amber-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                          />
                          <button
                            type="button"
                            onClick={() => setShowZipPassword((prev) => !prev)}
                            aria-label={showZipPassword ? 'Ocultar senha' : 'Mostrar senha'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                          >
                            {showZipPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                        <p className="text-[11px] text-amber-900/80">
                          Bancos como C6 Bank, Itaú, Bradesco e Santander costumam usar os primeiros dígitos do CPF, número do cartão ou data de nascimento como senha do ZIP.
                        </p>
                      </div>
                    );
                  })()}

                  <button
                    type="button"
                    disabled={parsing || !selectedZipEntry}
                    onClick={handleUnlockAndParseZip}
                    className="w-full py-3 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm"
                  >
                    {parsing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Descompactando e lendo extrato...</span>
                      </>
                    ) : (
                      <>
                        <FileArchive className="w-4 h-4" />
                        <span>Descompactar e Ler Extrato</span>
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".ofx,.qfx,.csv,.txt,.pdf,.zip,application/pdf,text/csv,application/zip,application/x-zip-compressed"
                    onChange={handleFileSelect}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={parsing}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full rounded-2xl border-2 border-dashed border-sky-300 bg-sky-50/60 hover:bg-sky-50 p-6 flex flex-col items-center justify-center gap-2.5 text-center transition-colors disabled:opacity-60"
                  >
                    <span className="w-12 h-12 rounded-2xl bg-sky-600 text-white flex items-center justify-center shadow-md shadow-sky-600/20">
                      {parsing ? <Loader2 className="w-6 h-6 animate-spin" /> : <Upload className="w-6 h-6" />}
                    </span>
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {parsing
                          ? 'Lendo extrato e identificando conta/cartão...'
                          : 'Selecionar arquivo OFX, CSV, PDF ou ZIP'}
                      </p>
                      <p className="text-xs text-slate-500 mt-1 max-w-sm">
                        Suporta conta corrente, poupança, <strong>fatura de cartão</strong> e <strong>arquivos .ZIP com senha</strong> (C6 Bank, Nubank, Itaú, BB e todos os bancos).
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-semibold text-sky-700 pt-1">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-sky-200">
                        <FileSpreadsheet className="w-3 h-3" /> OFX / CSV
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-sky-200">
                        <Sparkles className="w-3 h-3" /> PDF com IA
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-sky-200">
                        <FileArchive className="w-3 h-3" /> ZIP (com senha)
                      </span>
                    </div>
                  </button>
                </div>
              )}

              {/* Recent Statements History */}
              {bankStatements.length > 0 && (
                <div className="space-y-2 pt-1">
                  <h3 className="text-xs font-bold text-slate-700">Últimas conciliações realizadas</h3>
                  <div className="space-y-1.5 max-h-44 overflow-y-auto">
                    {bankStatements.slice(0, 5).map((st) => (
                      <div
                        key={st.id}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <BankLogoBadge bankName={st.bank_name} />
                          <div className="min-w-0">
                            <p className="font-bold text-slate-800 truncate">
                              {st.bank_name}
                              {st.account_number ? ` • ${st.account_type === 'credit_card' ? 'Final ' : ''}${st.account_number}` : ''}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {st.period_start && st.period_end
                                ? `${formatDateBR(st.period_start)} a ${formatDateBR(st.period_end)}`
                                : st.file_name}
                            </p>
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold text-emerald-700 shrink-0">
                          +{st.imported_count} / {st.reconciled_count} conc.
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              {/* Step 2: Account Identification Banner */}
              <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <BankLogoBadge bankName={resolvedBankName} />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-sky-950 flex items-center gap-1.5">
                        {autoMatchedAccountId ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>Conta / Cartão identificado automaticamente</span>
                          </>
                        ) : (
                          <>
                            {detectedAccountType === 'credit_card' ? (
                              <CreditCard className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                            ) : (
                              <Building2 className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                            )}
                            <span>Dados bancários detectados no arquivo</span>
                          </>
                        )}
                      </p>
                      <p className="text-[11px] text-sky-900/80 mt-0.5">
                        {resolvedBankName}
                        {parsed.branch ? ` • Ag ${parsed.branch}` : ''}
                        {detectedAccountNumber
                          ? ` • ${detectedAccountType === 'credit_card' ? 'Cartão final' : 'Conta'} ${detectedAccountNumber}`
                          : ''}
                        {parsed.periodStart && parsed.periodEnd
                          ? ` • ${formatDateBR(parsed.periodStart)} a ${formatDateBR(parsed.periodEnd)}`
                          : ''}
                      </p>
                      <span className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-full bg-white border border-sky-200 text-[10px] font-bold text-sky-900">
                        {targetGroupId ? (
                          targetIsPrivateSpace ? (
                            <>
                              <Lock className="w-3 h-3 text-emerald-600" />
                              <span>Destino: Conta Privada &quot;{targetGroupName}&quot;</span>
                            </>
                          ) : (
                            <>
                              <Users className="w-3 h-3 text-sky-600" />
                              <span>Destino: Grupo &quot;{targetGroupName}&quot;</span>
                            </>
                          )
                        ) : (
                          <>
                            <Lock className="w-3 h-3 text-emerald-600" />
                            <span>Destino: Minha Conta (Principal)</span>
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={resetToUpload}
                    className="text-[11px] font-semibold text-sky-700 hover:underline shrink-0"
                  >
                    Trocar arquivo
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-sky-900/70 mb-1">
                      Nome do banco (editável)
                    </label>
                    <input
                      type="text"
                      value={detectedBankName}
                      onChange={(e) => setDetectedBankName(e.target.value)}
                      placeholder="Ex.: Inter, Nubank, Itaú, C6 Bank"
                      className="w-full px-3 py-2 rounded-xl border border-sky-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-sky-900/70 mb-1">
                      {detectedAccountType === 'credit_card'
                        ? '4 últimos dígitos do cartão'
                        : 'Nº da conta bancária'}
                    </label>
                    <input
                      type="text"
                      value={detectedAccountNumber}
                      onChange={(e) => setDetectedAccountNumber(e.target.value)}
                      placeholder={
                        detectedAccountType === 'credit_card'
                          ? '4 últimos dígitos do cartão'
                          : 'Nº da conta bancária'
                      }
                      className="w-full px-3 py-2 rounded-xl border border-sky-200 bg-white text-xs text-slate-700"
                    />
                  </div>
                </div>

                <div>
                  <select
                    value={selectedAccountId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedAccountId(id);
                      const chosen = availableAccounts.find((a) => a.id === id);
                      if (chosen) {
                        setDetectedBankName(chosen.bank_name);
                      }
                    }}
                    aria-label="Selecionar conta ou cartão"
                    className="w-full px-3 py-2 rounded-xl border border-sky-200 bg-white text-xs font-semibold text-slate-700"
                  >
                    <option value="">
                      {autoCreateAccount
                        ? '+ Cadastrar nova conta/cartão automaticamente'
                        : 'Sem conta vinculada'}
                    </option>
                    {availableAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.nickname || acc.bank_name}
                        {acc.account_number
                          ? ` (${acc.account_type === 'credit_card' ? 'Final ' : ''}${acc.account_number})`
                          : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {!selectedAccountId && (
                  <label className="flex items-center gap-2 text-[11px] font-medium text-sky-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoCreateAccount}
                      onChange={(e) => setAutoCreateAccount(e.target.checked)}
                      className="w-3.5 h-3.5 accent-sky-600 rounded"
                    />
                    <span>Salvar esta conta/cartão no cadastro ao finalizar</span>
                  </label>
                )}
              </div>

              {parsed.warning && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-medium text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{parsed.warning}</span>
                </div>
              )}

              {newRows.length === 0 && matchedRows.length === 0 && duplicateRows.length > 0 && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-xs font-medium text-emerald-900 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    Este extrato já foi importado anteriormente! Todos os{' '}
                    <strong>{duplicateRows.length}</strong> lançamentos repetidos foram desconsiderados automaticamente.
                  </span>
                </div>
              )}

              {/* Summary Dashboard: Entradas x Saídas x Saldo */}
              {summary && (
                <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-bold text-slate-800">
                      Conferência de Entradas, Saídas e Saldo
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        Math.abs(summary.netDiff) < 0.01
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {Math.abs(summary.netDiff) < 0.01
                        ? 'Diferença R$ 0,00 (Batido)'
                        : `Diferença: ${formatCurrency(summary.netDiff)}`}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="bg-white rounded-xl p-2.5 border border-slate-100">
                      <p className="text-[10px] text-slate-500 flex items-center gap-1">
                        <ArrowUpCircle className="w-3 h-3 text-emerald-600" /> Entradas
                      </p>
                      <p className="font-bold text-emerald-700 tabular-nums mt-0.5">
                        {formatCurrency(summary.statementIncome)}
                      </p>
                      <p className="text-[10px] text-slate-400 tabular-nums">
                        App: {formatCurrency(summary.appIncomeAfter)}
                      </p>
                    </div>

                    <div className="bg-white rounded-xl p-2.5 border border-slate-100">
                      <p className="text-[10px] text-slate-500 flex items-center gap-1">
                        <ArrowDownCircle className="w-3 h-3 text-rose-600" /> Saídas
                      </p>
                      <p className="font-bold text-rose-700 tabular-nums mt-0.5">
                        {formatCurrency(summary.statementExpense)}
                      </p>
                      <p className="text-[10px] text-slate-400 tabular-nums">
                        App: {formatCurrency(summary.appExpenseAfter)}
                      </p>
                    </div>

                    <div className="bg-white rounded-xl p-2.5 border border-slate-100">
                      <p className="text-[10px] text-slate-500">
                        {parsed.accountType === 'credit_card' ? 'Total Fatura' : 'Saldo Final'}
                      </p>
                      <p className="font-bold text-slate-900 tabular-nums mt-0.5">
                        {summary.closingBalance !== null
                          ? formatCurrency(summary.closingBalance)
                          : formatCurrency(summary.statementNet)}
                      </p>
                      <p className="text-[10px] text-slate-400 tabular-nums">
                        {summary.openingBalance !== null
                          ? `Inic.: ${formatCurrency(summary.openingBalance)}`
                          : `Líq.: ${formatCurrency(summary.appNetAfter)}`}
                      </p>
                    </div>
                  </div>

                  {parsed.openingBalance !== null &&
                    parsed.openingBalance !== 0 &&
                    parsed.accountType !== 'credit_card' && (
                      <div className="space-y-1.5">
                        <label className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2 cursor-pointer">
                          <span className="text-[11px] font-medium text-slate-700">
                            Registrar Saldo Inicial do extrato ({formatCurrency(parsed.openingBalance)}) — entra no saldo anterior sem distorcer Entradas/Saídas do mês
                          </span>
                          <input
                            type="checkbox"
                            checked={includeOpeningBalance}
                            onChange={(e) => setIncludeOpeningBalance(e.target.checked)}
                            className="w-4 h-4 accent-emerald-600 rounded shrink-0"
                          />
                        </label>
                        {priorBalanceBeforePeriod !== null &&
                          Math.abs(priorBalanceBeforePeriod) >= 0.01 && (
                            <p className="text-[10.5px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5 leading-snug">
                              O FamiCash já herda {formatCurrency(priorBalanceBeforePeriod)} de meses anteriores. Só marque esta opção se este for o primeiro extrato desta conta para evitar duplicidade no saldo.
                            </p>
                          )}
                      </div>
                    )}
                </div>
              )}

              {/* Reconciliation Review Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {(
                  [
                    { id: 'new', label: `Novos (${newRows.length})` },
                    { id: 'matched', label: `Conciliados (${matchedRows.length})` },
                    { id: 'unmatched_app', label: `Só no FamiCash (${unmatchedExisting.length})` },
                    { id: 'duplicate', label: `Duplicados (${duplicateRows.length})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveReviewTab(t.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                      activeReviewTab === t.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Tab Content */}
              {activeReviewTab === 'new' && (
                <div className="space-y-2">
                  {newRows.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-4">
                      Nenhuma movimentação nova faltando no app — tudo já bateu ou foi importado!
                    </p>
                  ) : (
                    <>
                      <div className="flex items-center justify-between px-1">
                        <span className="text-[11px] text-slate-500">
                          Serão importados e marcados como conciliados
                        </span>
                        <button
                          type="button"
                          onClick={() => selectAllNew(!allNewSelected)}
                          className="text-[11px] font-bold text-emerald-700 hover:underline"
                        >
                          {allNewSelected ? 'Desmarcar todos' : 'Selecionar todos'}
                        </button>
                      </div>
                      {newRows.map(({ entry, selected }) => {
                        const typeCats = targetCategories.filter((c) => c.type === entry.type);
                        const compatibleExisting = unmatchedExisting.filter(
                          (tx) => tx.type === entry.type && Math.abs(tx.amount - entry.amount) < 0.01
                        );

                        return (
                          <div
                            key={entry.tempId}
                            className={`rounded-2xl border p-3 space-y-2 transition-colors ${
                              selected
                                ? 'bg-white border-slate-200'
                                : 'bg-slate-50 border-slate-100 opacity-60'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => toggleRowSelected(entry.tempId)}
                                className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                  selected
                                    ? 'bg-emerald-600 border-emerald-600 text-white'
                                    : 'border-slate-300 bg-white'
                                }`}
                                aria-label="Selecionar item"
                              >
                                {selected && <Check className="w-3.5 h-3.5" />}
                              </button>

                              <input
                                type="text"
                                value={entry.description}
                                onChange={(e) =>
                                  updateEntryField(entry.tempId, 'description', e.target.value)
                                }
                                className="flex-1 min-w-0 text-xs font-semibold text-slate-900 bg-transparent border-b border-transparent focus:border-emerald-500 focus:outline-none py-0.5"
                              />

                              <button
                                type="button"
                                onClick={() => toggleEntryType(entry.tempId)}
                                title="Clique para alternar entre Entrada e Saída"
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-bold tabular-nums shrink-0 border transition-colors ${
                                  entry.type === 'income'
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                                    : 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                                }`}
                              >
                                <span>
                                  {entry.type === 'income' ? '+' : '-'}{' '}
                                  {formatCurrency(entry.amount)}
                                </span>
                              </button>
                            </div>

                            {/* Detalhes ricos extraídos (Destinatário, CPF/CNPJ, Banco, Meio, Complemento) */}
                            <div className="pl-7 space-y-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-[10.5px] text-slate-800 max-w-full">
                                  <User className="w-3 h-3 text-slate-500 shrink-0" />
                                  <span className="font-bold text-slate-500 shrink-0">
                                    {entry.type === 'income' ? 'De:' : 'Para:'}
                                  </span>
                                  <input
                                    type="text"
                                    value={entry.counterparty_name ?? ''}
                                    onChange={(e) =>
                                      updateEntryField(
                                        entry.tempId,
                                        'counterparty_name',
                                        e.target.value
                                      )
                                    }
                                    placeholder="Destinatário / estabelecimento"
                                    className="bg-transparent font-semibold text-slate-900 focus:outline-none min-w-[110px] max-w-[190px]"
                                  />
                                </div>
                                {entry.payment_method && (
                                  <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 text-[10px] font-bold">
                                    {entry.payment_method}
                                  </span>
                                )}
                                {entry.counterparty_bank && (
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[10px] font-bold">
                                    {entry.counterparty_bank}
                                  </span>
                                )}
                                {entry.counterparty_document && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium tabular-nums">
                                    {entry.counterparty_document}
                                  </span>
                                )}
                              </div>
                              {entry.statement_details &&
                                entry.statement_details !== entry.description && (
                                  <p className="text-[10px] text-slate-500 leading-snug break-words">
                                    {entry.statement_details}
                                  </p>
                                )}
                            </div>

                            <div className="flex items-center justify-between gap-2 pl-7 flex-wrap">
                              <span className="text-[11px] text-slate-500">
                                {formatDateBR(entry.transaction_date)}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <select
                                  value={entry.category_id}
                                  onChange={(e) =>
                                    updateEntryField(entry.tempId, 'category_id', e.target.value)
                                  }
                                  className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] bg-slate-50 text-slate-700"
                                >
                                  {typeCats.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.name}
                                    </option>
                                  ))}
                                </select>

                                {compatibleExisting.length > 0 && (
                                  <select
                                    value=""
                                    onChange={(e) => {
                                      if (e.target.value) {
                                        linkNewToExisting(entry.tempId, e.target.value);
                                      }
                                    }}
                                    className="px-2 py-1 rounded-lg border border-sky-200 bg-sky-50 text-[11px] font-semibold text-sky-800"
                                  >
                                    <option value="">Vincular existente...</option>
                                    {compatibleExisting.map((tx) => (
                                      <option key={tx.id} value={tx.id}>
                                        {tx.description} ({formatDateBR(tx.transaction_date)})
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>
              )}

              {activeReviewTab === 'matched' && (
                <div className="space-y-2">
                  {matchedRows.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-4">
                      Nenhum lançamento pré-existente coincidiu automaticamente com o extrato.
                    </p>
                  ) : (
                    matchedRows.map(({ entry, selected, matchedTransaction, daysDiff }) => (
                      <div
                        key={entry.tempId}
                        className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => toggleRowSelected(entry.tempId)}
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                selected
                                  ? 'bg-emerald-600 border-emerald-600 text-white'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              {selected && <Check className="w-3.5 h-3.5" />}
                            </button>
                            <Link2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            <span className="text-xs font-bold text-slate-900 truncate">
                              {entry.description}
                            </span>
                          </div>
                          <span
                            className={`text-xs font-bold tabular-nums shrink-0 ${
                              entry.type === 'income' ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {formatCurrency(entry.amount)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pl-7 text-[11px] text-slate-600">
                          <span className="truncate">
                            Já no FamiCash: <strong>{matchedTransaction?.description}</strong> (
                            {formatDateBR(matchedTransaction?.transaction_date)}
                            {daysDiff ? ` • ±${daysDiff}d` : ''})
                          </span>
                          <button
                            type="button"
                            onClick={() => unlinkMatchedRow(entry.tempId)}
                            className="inline-flex items-center gap-1 text-slate-500 hover:text-rose-600 font-semibold shrink-0"
                          >
                            <Unlink2 className="w-3 h-3" />
                            <span>Desvincular</span>
                          </button>
                        </div>
                        {(entry.counterparty_name || entry.payment_method || entry.counterparty_bank || entry.counterparty_document) && (
                          <div className="flex items-center gap-1.5 pl-7 flex-wrap text-[10px]">
                            {entry.counterparty_name && (
                              <span className="px-1.5 py-0.5 rounded bg-white text-slate-800 font-semibold border border-emerald-200">
                                {entry.type === 'income' ? 'De: ' : 'Para: '}
                                {entry.counterparty_name}
                              </span>
                            )}
                            {entry.payment_method && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 font-bold">
                                {entry.payment_method}
                              </span>
                            )}
                            {entry.counterparty_bank && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 font-bold">
                                {entry.counterparty_bank}
                              </span>
                            )}
                            {entry.counterparty_document && (
                              <span className="text-slate-500 tabular-nums">
                                {entry.counterparty_document}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeReviewTab === 'unmatched_app' && (
                <div className="space-y-2">
                  {unmatchedExisting.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-4">
                      Todos os lançamentos do FamiCash neste período foram encontrados no extrato!
                    </p>
                  ) : (
                    <>
                      <p className="text-[11px] text-slate-500 px-1">
                        Itens lançados manualmente ou por foto neste período que não constam neste extrato (ex.: dinheiro ou outro cartão):
                      </p>
                      {unmatchedExisting.map((tx) => (
                        <div
                          key={tx.id}
                          className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-amber-50/50 border border-amber-200/80 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 truncate">{tx.description}</p>
                            <p className="text-[11px] text-slate-500">
                              {formatDateBR(tx.transaction_date)} • {tx.category?.name || 'Sem categoria'}
                            </p>
                          </div>
                          <span
                            className={`font-bold tabular-nums shrink-0 ${
                              tx.type === 'income' ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {tx.type === 'income' ? '+' : '-'} {formatCurrency(tx.amount)}
                          </span>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}

              {activeReviewTab === 'duplicate' && (
                <div className="space-y-2">
                  {duplicateRows.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-4">
                      Nenhuma linha duplicada detectada.
                    </p>
                  ) : (
                    duplicateRows.map(({ entry }) => (
                      <div
                        key={entry.tempId}
                        className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs opacity-75"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800 truncate">{entry.description}</p>
                          <p className="text-[11px] text-slate-500">
                            {formatDateBR(entry.transaction_date)} • Já importado anteriormente
                          </p>
                        </div>
                        <span className="font-bold tabular-nums text-slate-600 shrink-0">
                          {formatCurrency(entry.amount)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* 3. Always-visible Sticky Footer */}
        {(parsed || errorMsg) && (
          <div className="shrink-0 px-5 py-3.5 pb-safe border-t border-slate-200 bg-white shadow-[0_-4px_16px_rgba(15,23,42,0.06)] space-y-2">
            {errorMsg && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700">
                {errorMsg}
              </div>
            )}
            {parsed && summary && (
              allDuplicatesOnly ? (
                <button
                  type="button"
                  onClick={handleClose}
                  className="w-full py-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>Fechar ({duplicateRows.length} repetidos desconsiderados)</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={applying}
                  onClick={handleConfirmReconciliation}
                  className="w-full py-3.5 rounded-2xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all shadow-md shadow-sky-600/20"
                >
                  <FileText className="w-4 h-4" />
                  <span>
                    {applying
                      ? 'Gravando conciliação no banco...'
                      : `Aplicar Conciliação (${summary.selectedNewCount + (includeOpeningBalance && parsed.openingBalance ? 1 : 0)} novos • ${summary.selectedMatchedCount} conciliados${duplicateRows.length > 0 ? ` • ${duplicateRows.length} repetidos ignorados` : ''})`}
                  </span>
                </button>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
}
