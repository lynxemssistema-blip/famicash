import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  CreditCard,
  Download,
  FileText,
  ImagePlus,
  Loader2,
  Lock,
  Maximize2,
  MessageCircle,
  Paperclip,
  Plus,
  Scale,
  Share2,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useApp, type ReceiptEditAction } from '../context/AppContext';
import { buildInstallmentTransactions, getInvoiceCycleForDate } from '../lib/creditCard';
import { formatCurrency, formatMonthYear, getTodayISO, parseCurrencyInput } from '../lib/format';
import { compressReceiptImage } from '../lib/imageCompress';
import { computeExpenseSplits, type SplitMode } from '../lib/splits';
import { isPdfReceiptFile, scanReceipt, type ReceiptScanResult } from '../services/receiptScanner';
import type {
  BankAccount,
  Category,
  FamilyMemberWithProfile,
  TransactionType,
  TransactionWithRelations,
} from '../types/database';
import { CATEGORY_ICON_OPTIONS, CategoryIcon } from './CategoryIcon';
import { ReceiptViewerModal } from './ReceiptViewerModal';

interface QuickTransactionModalProps {
  open: boolean;
  editingTransaction: TransactionWithRelations | null;
  initialReceiptFile?: File | null;
  onClearInitialReceiptFile?: () => void;
  onClose: () => void;
}

export function QuickTransactionModal({
  open,
  editingTransaction,
  initialReceiptFile = null,
  onClearInitialReceiptFile,
  onClose,
}: QuickTransactionModalProps) {
  const {
    mode,
    workspace,
    period,
    groups,
    personalAccounts,
    sharedGroups,
    categories,
    bankAccounts,
    members,
    user,
    isGroupAdmin,
    isSuperAdmin,
    whatsappLinked,
    getSpaceBankAccounts,
    getSpaceCategories,
    getSpaceMembers,
    createCategoryForSpace,
    addTransaction,
    addInstallmentTransactions,
    editTransaction,
    removeTransaction,
    getReceiptUrl,
    showToast,
  } = useApp();

  const [destination, setDestination] = useState<'personal' | 'group'>('personal');
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [alsoShare, setAlsoShare] = useState(false);
  const [shareGroupIds, setShareGroupIds] = useState<string[]>([]);
  const [type, setType] = useState<TransactionType>('expense');
  const [amountRaw, setAmountRaw] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [showNewCategory, setShowNewCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryIcon, setNewCategoryIcon] = useState('flame');
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [bankAccountId, setBankAccountId] = useState<string>('');
  const [installments, setInstallments] = useState<number>(1);
  const [counterpartyName, setCounterpartyName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [scanPreviewUrl, setScanPreviewUrl] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ReceiptScanResult | null>(null);
  const [pendingReceiptDataUrl, setPendingReceiptDataUrl] = useState<string | null>(null);
  const [existingReceiptUrl, setExistingReceiptUrl] = useState<string | null>(null);
  const [loadingExistingReceipt, setLoadingExistingReceipt] = useState(false);
  const [removeExistingReceipt, setRemoveExistingReceipt] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const prevOpenKeyRef = useRef<string | null>(null);

  const isEditing = Boolean(editingTransaction);

  // Espaço-alvo isolado (corrige bug Grupo -> Individual mantendo contas e categorias certas)
  const targetSpaceGroupId = isEditing
    ? editingTransaction?.group_id ?? null
    : destination === 'group'
    ? selectedGroupId || null
    : null;

  const [scopedAccounts, setScopedAccounts] = useState<BankAccount[]>(bankAccounts);
  const [scopedCategories, setScopedCategories] = useState<Category[]>(categories);
  const [scopedMembers, setScopedMembers] = useState<FamilyMemberWithProfile[]>(members);

  // Rateio do Grupo
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splitMode, setSplitMode] = useState<Exclude<SplitMode, 'none'>>('equal');
  const [paidByUserId, setPaidByUserId] = useState<string>('');
  const [splitParticipants, setSplitParticipants] = useState<string[]>([]);
  const [splitWeights, setSplitWeights] = useState<Record<string, string>>({});
  const [splitPercents, setSplitPercents] = useState<Record<string, string>>({});
  const [splitExactAmounts, setSplitExactAmounts] = useState<Record<string, string>>({});

  const canModify =
    !editingTransaction ||
    isSuperAdmin ||
    editingTransaction.user_id === user?.id ||
    (editingTransaction.group_id !== null && isGroupAdmin);

  useEffect(() => {
    if (!open) {
      prevOpenKeyRef.current = null;
      return;
    }

    const openKey = editingTransaction ? `edit:${editingTransaction.id}` : 'create';
    if (prevOpenKeyRef.current === openKey) {
      return;
    }
    prevOpenKeyRef.current = openKey;

    if (editingTransaction) {
      setDestination(editingTransaction.group_id ? 'group' : 'personal');
      setSelectedGroupId(editingTransaction.group_id ?? groups[0]?.group.id ?? '');
      setAlsoShare(false);
      setType(editingTransaction.type);
      setAmountRaw(String(editingTransaction.amount).replace('.', ','));
      setDescription(editingTransaction.description);
      setCounterpartyName(editingTransaction.counterparty_name ?? '');
      setPaymentMethod(editingTransaction.payment_method ?? '');
      setCategoryId(editingTransaction.category_id ?? '');
      setBankAccountId(editingTransaction.bank_account_id ?? '');
      setDate(editingTransaction.transaction_date);
      const editSplitMode = editingTransaction.split_mode ?? 'none';
      const hasEditSplit = Boolean(
        editingTransaction.group_id &&
          editingTransaction.type === 'expense' &&
          editSplitMode !== 'none'
      );
      setSplitEnabled(hasEditSplit);
      setSplitMode(editSplitMode !== 'none' ? editSplitMode : 'equal');
      setPaidByUserId(editingTransaction.paid_by_user_id || editingTransaction.user_id || user?.id || '');
      const existingSplits = editingTransaction.splits ?? [];
      setSplitParticipants(existingSplits.map((s) => s.user_id));
      const exMap: Record<string, string> = {};
      const pctMap: Record<string, string> = {};
      const wMap: Record<string, string> = {};
      for (const s of existingSplits) {
        exMap[s.user_id] = String(s.share_amount).replace('.', ',');
        if (s.share_percent != null) pctMap[s.user_id] = String(s.share_percent);
        if (s.share_weight != null) wMap[s.user_id] = String(s.share_weight);
      }
      setSplitExactAmounts(exMap);
      setSplitPercents(pctMap);
      setSplitWeights(wMap);
    } else {
      const defaultIsGroup = workspace.type === 'group';
      setDestination(defaultIsGroup ? 'group' : 'personal');
      const firstGroupId =
        workspace.type === 'group' ? workspace.group.id : groups[0]?.group.id ?? '';
      setSelectedGroupId(firstGroupId);
      setShareGroupIds(sharedGroups[0]?.group.id ? [sharedGroups[0].group.id] : []);
      setAlsoShare(false);
      setType('expense');
      setAmountRaw('');
      setDescription('');
      setCounterpartyName('');
      setPaymentMethod('');
      setCategoryId('');
      setBankAccountId('');
      setDate(getTodayISO());
      const defaultGroupObj =
        workspace.type === 'group' && workspace.group.space_kind !== 'personal'
          ? workspace.group
          : null;
      setSplitEnabled(defaultGroupObj?.group_mode === 'event');
      setSplitMode('equal');
      setPaidByUserId(user?.id ?? '');
      setSplitParticipants([]);
      setSplitExactAmounts({});
      setSplitPercents({});
      setSplitWeights({});
    }
    setScanning(false);
    setScanPreviewUrl(null);
    setScanResult(null);
    setPendingReceiptDataUrl(null);
    setInstallments(1);
    setExistingReceiptUrl(null);
    setLoadingExistingReceipt(false);
    setRemoveExistingReceipt(false);
    setLightboxOpen(false);
    setSubmitError(null);
    setConfirmDelete(false);
  }, [open, editingTransaction, workspace, groups, sharedGroups, user?.id]);

  // Carrega contas bancárias, categorias e membros do espaço-alvo sempre que destination/selectedGroupId mudar
  useEffect(() => {
    if (!open) return;
    let active = true;
    const isTargetSharedGroup = Boolean(
      targetSpaceGroupId && sharedGroups.some((g) => g.group.id === targetSpaceGroupId)
    );

    Promise.all([
      getSpaceBankAccounts(targetSpaceGroupId),
      getSpaceCategories(targetSpaceGroupId),
      isTargetSharedGroup && targetSpaceGroupId
        ? getSpaceMembers(targetSpaceGroupId)
        : Promise.resolve([]),
    ])
      .then(([accs, cats, mems]) => {
        if (!active) return;
        setScopedAccounts(accs);
        setScopedCategories(cats);
        setScopedMembers(mems);
        setBankAccountId((prev) => (accs.some((a) => a.id === prev) ? prev : ''));

        if (isTargetSharedGroup && mems.length > 0) {
          setPaidByUserId((prev) => (mems.some((m) => m.user_id === prev) ? prev : user?.id ?? mems[0].user_id));
          if (!isEditing) {
            setSplitParticipants((prev) =>
              prev.length > 0 && prev.every((id) => mems.some((m) => m.user_id === id))
                ? prev
                : mems.map((m) => m.user_id)
            );
            const grp = sharedGroups.find((g) => g.group.id === targetSpaceGroupId)?.group;
            if (grp?.group_mode === 'event') {
              setSplitEnabled(true);
            }
          }
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [
    open,
    targetSpaceGroupId,
    isEditing,
    sharedGroups,
    user?.id,
    getSpaceBankAccounts,
    getSpaceCategories,
    getSpaceMembers,
  ]);

  useEffect(() => {
    if (!open || !editingTransaction?.receipt_path || removeExistingReceipt || pendingReceiptDataUrl) {
      return;
    }
    let active = true;
    setLoadingExistingReceipt(true);
    getReceiptUrl(editingTransaction.receipt_path)
      .then((url) => {
        if (active) setExistingReceiptUrl(url);
      })
      .catch(() => {
        if (active) setExistingReceiptUrl(null);
      })
      .finally(() => {
        if (active) setLoadingExistingReceipt(false);
      });
    return () => {
      active = false;
    };
  }, [
    open,
    editingTransaction?.receipt_path,
    removeExistingReceipt,
    pendingReceiptDataUrl,
    getReceiptUrl,
  ]);

  const handleScanFile = useCallback(
    async (file: File) => {
      setScanning(true);
      setScanResult(null);
      try {
        const isPdf = isPdfReceiptFile(file);
        const compressed = isPdf ? undefined : await compressReceiptImage(file);
        if (compressed) {
          setPendingReceiptDataUrl(compressed.previewDataUrl);
          setScanPreviewUrl(compressed.previewDataUrl);
        } else {
          setPendingReceiptDataUrl(null);
          setScanPreviewUrl(null);
        }
        setRemoveExistingReceipt(false);

        const { result } = await scanReceipt({
          file,
          compressed,
          categories,
          mode,
        });
        setScanResult(result);

        if (!result.is_receipt) {
          showToast(
            'A foto foi anexada ao lançamento, mas não parece ser um cupom. Preencha os valores manualmente se desejar.',
            'info'
          );
          return;
        }

        setType(result.type);
        if (result.amount > 0) {
          setAmountRaw(result.amount.toFixed(2).replace('.', ','));
        }
        if (result.description) {
          setDescription(result.description);
        }
        if (result.category_id) {
          setCategoryId(result.category_id);
        }
        if (result.transaction_date) {
          setDate(result.transaction_date);
        }
        showToast('Notinha lida pela IA e foto anexada! Confira os dados e confirme.', 'success');
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Não foi possível ler os dados da notinha.',
          'error'
        );
      } finally {
        setScanning(false);
      }
    },
    [categories, mode, showToast]
  );

  const handleAttachOnlyFile = useCallback(
    async (file: File) => {
      setScanning(true);
      try {
        const compressed = await compressReceiptImage(file);
        setPendingReceiptDataUrl(compressed.previewDataUrl);
        setScanPreviewUrl(compressed.previewDataUrl);
        setRemoveExistingReceipt(false);
        showToast('Nova foto anexada! Clique em "Salvar Alterações" para gravar no banco.', 'info');
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Não foi possível preparar a foto selecionada.',
          'error'
        );
      } finally {
        setScanning(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (open && !editingTransaction && initialReceiptFile) {
      const fileToScan = initialReceiptFile;
      onClearInitialReceiptFile?.();
      handleScanFile(fileToScan);
    }
  }, [open, editingTransaction, initialReceiptFile, onClearInitialReceiptFile, handleScanFile]);

  function onFileInputChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      if (isEditing) {
        handleAttachOnlyFile(file);
      } else {
        handleScanFile(file);
      }
    }
  }

  const filteredCategories = useMemo(
    () => scopedCategories.filter((c) => c.type === type),
    [scopedCategories, type]
  );

  const isTargetSharedGroup = Boolean(
    targetSpaceGroupId && sharedGroups.some((g) => g.group.id === targetSpaceGroupId)
  );
  const parsedAmount = parseCurrencyInput(amountRaw);
  const splitPreview = useMemo(() => {
    if (!isTargetSharedGroup || type !== 'expense' || !splitEnabled || parsedAmount <= 0 || splitParticipants.length === 0) {
      return { shares: [], error: null as string | null };
    }
    try {
      const shares = computeExpenseSplits({
        totalAmount: parsedAmount,
        mode: splitMode,
        participants: splitParticipants.map((uid) => ({
          userId: uid,
          exactAmount: parseCurrencyInput(splitExactAmounts[uid] ?? '0'),
          percent: Number((splitPercents[uid] ?? '0').replace(',', '.')) || 0,
          weight: Number((splitWeights[uid] ?? '1').replace(',', '.')) || 0,
        })),
      });
      return { shares, error: null as string | null };
    } catch (err) {
      return { shares: [], error: err instanceof Error ? err.message : 'Verifique os valores do rateio.' };
    }
  }, [
    isTargetSharedGroup,
    type,
    splitEnabled,
    parsedAmount,
    splitParticipants,
    splitMode,
    splitExactAmounts,
    splitPercents,
    splitWeights,
  ]);

  const differentMonthLabel = useMemo(() => {
    const [yearStr, monthStr] = date.slice(0, 10).split('-');
    const y = Number(yearStr);
    const m = Number(monthStr);
    if (Number.isFinite(y) && Number.isFinite(m) && (y !== period.year || m !== period.month)) {
      return formatMonthYear(y, m);
    }
    return null;
  }, [date, period.year, period.month]);

  // Auto-select first category of matching type if current isn't valid
  useEffect(() => {
    if (!open) return;
    const valid = filteredCategories.some((c) => c.id === categoryId);
    if (!valid && filteredCategories.length > 0) {
      setCategoryId(filteredCategories[0].id);
    }
  }, [open, filteredCategories, categoryId]);

  function toggleShareGroup(groupId: string) {
    setShareGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  }

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canModify) return;
    setSubmitError(null);

    const amount = parseCurrencyInput(amountRaw);
    if (amount <= 0) {
      const msg = 'Informe um valor maior que R$ 0,00.';
      setSubmitError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!description.trim()) {
      const msg = 'Informe uma descrição para o lançamento.';
      setSubmitError(msg);
      showToast(msg, 'error');
      return;
    }

    const targetGroupId = destination === 'group' ? selectedGroupId || null : null;
    if (destination === 'group' && !targetGroupId) {
      const msg = 'Selecione um grupo familiar.';
      setSubmitError(msg);
      showToast(msg, 'error');
      return;
    }

    setSubmitting(true);
    try {
      let computedSplits:
        | Array<{ user_id: string; share_amount: number; share_weight?: number | null; share_percent?: number | null }>
        | undefined;
      let effectiveSplitMode: SplitMode = 'none';

      if (isTargetSharedGroup && type === 'expense' && splitEnabled) {
        if (splitParticipants.length === 0) {
          throw new Error('Selecione ao menos 1 participante para o rateio.');
        }
        const computed = computeExpenseSplits({
          totalAmount: amount,
          mode: splitMode,
          participants: splitParticipants.map((uid) => ({
            userId: uid,
            exactAmount: parseCurrencyInput(splitExactAmounts[uid] ?? '0'),
            percent: Number((splitPercents[uid] ?? '0').replace(',', '.')) || 0,
            weight: Number((splitWeights[uid] ?? '1').replace(',', '.')) || 0,
          })),
        });
        effectiveSplitMode = splitMode;
        computedSplits = computed.map((s) => ({
          user_id: s.userId,
          share_amount: s.shareAmount,
          share_weight: s.shareWeight ?? null,
          share_percent: s.sharePercent ?? null,
        }));
      }

      const selectedAccount = scopedAccounts.find((a) => a.id === bankAccountId) ?? null;
      if (!isEditing && selectedAccount?.account_type === 'credit_card' && type === 'expense' && installments > 1) {
        const installmentRows = buildInstallmentTransactions({
          groupId: targetGroupId,
          categoryId: categoryId || null,
          bankAccountId: selectedAccount.id,
          totalAmount: amount,
          installments,
          description: description.trim(),
          firstDateIso: date,
          paidByUserId: targetGroupId ? paidByUserId || user?.id || null : null,
          source: scanResult ? 'receipt_ai' : 'app',
        });
        await addInstallmentTransactions(
          installmentRows.map((row) => ({
            ...row,
            counterparty_name: counterpartyName.trim() || null,
            payment_method: paymentMethod.trim() || 'Cartão de Crédito',
          }))
        );
        onClose();
        return;
      }

      const payload = {
        group_id: targetGroupId,
        category_id: categoryId || null,
        bank_account_id: bankAccountId || null,
        type,
        amount,
        description: description.trim(),
        transaction_date: date,
        paid_by_user_id: targetGroupId ? paidByUserId || user?.id || null : null,
        split_mode: effectiveSplitMode,
        counterparty_name: counterpartyName.trim() || null,
        payment_method: paymentMethod.trim() || null,
        source: scanResult ? ('receipt_ai' as const) : ('app' as const),
        splits: computedSplits,
      };

      if (editingTransaction) {
        let receiptChange: ReceiptEditAction | undefined;
        if (pendingReceiptDataUrl) {
          receiptChange = {
            action: 'replace',
            dataUrl: pendingReceiptDataUrl,
            groupId: targetGroupId,
            oldReceiptPath: editingTransaction.receipt_path,
          };
        } else if (removeExistingReceipt && editingTransaction.receipt_path) {
          receiptChange = {
            action: 'remove',
            oldReceiptPath: editingTransaction.receipt_path,
          };
        }
        await editTransaction(editingTransaction.id, payload, receiptChange);
      } else {
        if (destination === 'personal' && alsoShare && shareGroupIds.length === 0) {
          const msg = 'Selecione ao menos um grupo para refletir o lançamento.';
          setSubmitError(msg);
          showToast(msg, 'error');
          setSubmitting(false);
          return;
        }
        const mirrorGroupIds =
          destination === 'personal' && alsoShare ? shareGroupIds : [];
        await addTransaction(payload, mirrorGroupIds, pendingReceiptDataUrl);
      }
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao salvar lançamento.';
      setSubmitError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!editingTransaction || !canModify) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      await removeTransaction(editingTransaction.id);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao excluir lançamento.';
      setSubmitError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden">
        {/* 1. Sticky Header */}
        <div className="shrink-0 flex items-center justify-between px-4 pt-3 pb-2.5 border-b border-slate-100">
          <h2 className="text-sm font-bold text-slate-900">
            {isEditing ? 'Detalhes do Lançamento' : 'Lançamento Rápido'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar lançamento"
            className="p-1.5 rounded-full bg-slate-100 text-slate-500 hover:text-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 2. Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {!canModify && (
            <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-xl px-3.5 py-2.5">
              Apenas o autor do lançamento ou o administrador do grupo pode editar ou excluir este registro.
            </div>
          )}

        {/* Hidden Camera & Gallery inputs shared between create & edit modes */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={onFileInputChange}
          className="hidden"
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*,application/pdf"
          onChange={onFileInputChange}
          className="hidden"
        />

        {/* AI Receipt Scanner Bar (when creating) */}
        {!isEditing && (
          <div className="rounded-2xl border border-emerald-200/80 bg-gradient-to-r from-emerald-50 to-teal-50/70 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  {scanning ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-emerald-950 truncate">
                    {scanning ? 'Agente IA lendo comprovante...' : 'Foto + Leitura com IA'}
                  </p>
                  <p className="text-[10px] text-emerald-800/80 truncate">
                    {whatsappLinked
                      ? 'Dica: envie áudio ou foto direto pro FamiCash no WhatsApp'
                      : 'Lê valor, data, categoria e salva a foto junto no banco'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => cameraInputRef.current?.click()}
                  className="px-2.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Foto</span>
                </button>
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => galleryInputRef.current?.click()}
                  aria-label="Escolher da galeria"
                  className="px-2.5 py-2 rounded-xl bg-white border border-emerald-200 hover:bg-emerald-50 disabled:opacity-50 text-emerald-800 text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {(pendingReceiptDataUrl || scanResult) && (
              <div className="bg-white rounded-xl border border-emerald-200/80 p-2.5 flex items-start gap-2.5">
                {pendingReceiptDataUrl || scanPreviewUrl ? (
                  <button
                    type="button"
                    onClick={() => setLightboxOpen(true)}
                    title="Ampliar foto"
                    className="relative group shrink-0"
                  >
                    <img
                      src={pendingReceiptDataUrl || scanPreviewUrl || ''}
                      alt="Prévia do comprovante"
                      className="w-12 h-16 object-cover rounded-lg border border-slate-200"
                    />
                    <span className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 rounded-lg flex items-center justify-center text-white transition-opacity">
                      <Maximize2 className="w-3.5 h-3.5" />
                    </span>
                  </button>
                ) : (
                  <span className="w-11 h-12 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
                    <FileText className="w-5 h-5" />
                  </span>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    {scanResult ? (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          !scanResult.is_receipt || scanResult.confidence === 'low'
                            ? 'bg-rose-100 text-rose-700'
                            : scanResult.confidence === 'high'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {!scanResult.is_receipt
                          ? 'Não parece um cupom'
                          : scanResult.confidence === 'high'
                          ? 'Alta confiança'
                          : scanResult.confidence === 'medium'
                          ? 'Confira os dados'
                          : 'Baixa confiança — revise'}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                        Foto anexada
                      </span>
                    )}
                    <div className="flex items-center gap-2">
                      {pendingReceiptDataUrl && (
                        <button
                          type="button"
                          onClick={() => setLightboxOpen(true)}
                          className="text-[10px] font-bold text-slate-600 hover:underline inline-flex items-center gap-0.5"
                        >
                          <Maximize2 className="w-3 h-3" />
                          <span>Ampliar</span>
                        </button>
                      )}
                      {pendingReceiptDataUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setPendingReceiptDataUrl(null);
                            setScanPreviewUrl(null);
                            setScanResult(null);
                          }}
                          className="text-[10px] font-bold text-rose-600 hover:underline"
                        >
                          Remover foto
                        </button>
                      )}
                    </div>
                  </div>
                  {pendingReceiptDataUrl && (
                    <p className="text-[10px] font-semibold text-emerald-700">
                      {scanResult?.is_receipt
                        ? 'Dados preenchidos! Confira e toque em "Salvar Lançamento + Foto" abaixo para gravar.'
                        : 'Foto anexada — toque em "Salvar Lançamento + Foto" abaixo para gravar.'}
                    </p>
                  )}
                  {scanResult?.items_summary && (
                    <p className="text-[11px] text-slate-600 leading-snug">
                      {scanResult.items_summary}
                    </p>
                  )}
                  {scanResult?.warning && (
                    <p className="text-[11px] text-amber-700 font-medium leading-snug">
                      {scanResult.warning}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Saved Receipt Card (when viewing / editing an existing transaction) */}
        {isEditing && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Paperclip className="w-3.5 h-3.5 text-emerald-600" />
                <span>Comprovante / Foto da Movimentação</span>
              </span>
              {canModify && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={scanning}
                    onClick={() => cameraInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <Camera className="w-3 h-3" />
                    <span>{pendingReceiptDataUrl || (editingTransaction?.receipt_path && !removeExistingReceipt) ? 'Trocar' : 'Foto'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={scanning}
                    onClick={() => galleryInputRef.current?.click()}
                    aria-label="Escolher foto da galeria"
                    className="px-2 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-50 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {loadingExistingReceipt ? (
              <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                <span>Carregando foto salva...</span>
              </div>
            ) : pendingReceiptDataUrl || (existingReceiptUrl && !removeExistingReceipt) ? (
              <div className="flex items-center gap-3 bg-white rounded-xl border border-slate-200 p-2.5">
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  className="relative group shrink-0"
                  title="Abrir comprovante em tela cheia"
                >
                  <img
                    src={pendingReceiptDataUrl || existingReceiptUrl || ''}
                    alt="Comprovante anexado"
                    className="w-14 h-16 object-cover rounded-lg border border-slate-200"
                  />
                  <span className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 rounded-lg flex items-center justify-center text-white transition-opacity">
                    <Maximize2 className="w-4 h-4" />
                  </span>
                </button>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="text-[11px] font-semibold text-emerald-700">
                    {pendingReceiptDataUrl
                      ? 'Nova foto pronta para salvar'
                      : 'Foto salva e vinculada a este lançamento'}
                  </p>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setLightboxOpen(true)}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <Maximize2 className="w-3 h-3" />
                      <span>Ampliar</span>
                    </button>
                    <a
                      href={pendingReceiptDataUrl || existingReceiptUrl || '#'}
                      download={`comprovante-${date || 'famicash'}.jpg`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <Download className="w-3 h-3" />
                      <span>Baixar</span>
                    </a>
                    {canModify && (
                      <button
                        type="button"
                        onClick={() => {
                          setPendingReceiptDataUrl(null);
                          setRemoveExistingReceipt(true);
                        }}
                        className="px-2 py-1 rounded-lg text-rose-600 hover:bg-rose-50 text-[11px] font-semibold"
                      >
                        Remover
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                {removeExistingReceipt
                  ? 'A foto atual será removida ao salvar alterações.'
                  : canModify
                  ? 'Nenhuma foto anexada. Use Foto ou Galeria para vincular um comprovante.'
                  : 'Nenhuma foto anexada neste lançamento.'}
              </p>
            )}
          </div>
        )}

        <form id="quick-tx-form" onSubmit={handleSubmit} className="space-y-3">
          {/* Transcrição / origem WhatsApp */}
          {isEditing && editingTransaction?.source?.startsWith('whatsapp_') && (
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-2.5 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-emerald-900">
                <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                <span>
                  Registrado via WhatsApp (
                  {editingTransaction.source === 'whatsapp_audio'
                    ? 'Áudio'
                    : editingTransaction.source === 'whatsapp_photo'
                    ? 'Foto'
                    : 'Texto'}
                  )
                </span>
              </div>
              {editingTransaction.source_transcript && (
                <p className="text-[11px] text-emerald-800 italic">
                  “{editingTransaction.source_transcript}”
                </p>
              )}
            </div>
          )}

          {/* 1. Destination: Individual vs Família */}
          {!isEditing && (
            <div className="space-y-1.5">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Onde registrar?
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDestination('personal')}
                  className={`py-2 px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                    destination === 'personal'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Individual</span>
                </button>

                <button
                  type="button"
                  disabled={groups.length === 0}
                  onClick={() => setDestination('group')}
                  className={`py-2 px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all disabled:opacity-40 ${
                    destination === 'group'
                      ? 'border-sky-600 bg-sky-50 text-sky-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>{personalAccounts.length > 0 ? 'Grupo / Conta Extra' : 'Grupo'}</span>
                </button>
              </div>

              {destination === 'group' && groups.length > 0 && (
                <select
                  value={selectedGroupId}
                  onChange={(e) => setSelectedGroupId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-slate-50"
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

              {destination === 'personal' && sharedGroups.length > 0 && (
                <label className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2 cursor-pointer">
                  <span className="flex items-center gap-2 text-xs font-medium text-slate-700">
                    <Share2 className="w-3.5 h-3.5 text-sky-600" />
                    <span>
                      {sharedGroups.length > 1
                        ? 'Também refletir nos grupos'
                        : 'Também refletir no grupo compartilhado'}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={alsoShare}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setAlsoShare(checked);
                      if (checked && shareGroupIds.length === 0 && sharedGroups[0]?.group.id) {
                        setShareGroupIds([sharedGroups[0].group.id]);
                      }
                    }}
                    className="w-4 h-4 accent-emerald-600 rounded"
                  />
                </label>
              )}

              {destination === 'personal' && alsoShare && sharedGroups.length > 0 && (
                <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <span className="text-[10px] font-bold text-slate-500">
                      Selecione os grupos ({shareGroupIds.length} selecionado
                      {shareGroupIds.length === 1 ? '' : 's'})
                    </span>
                    {sharedGroups.length > 1 && (
                      <div className="flex items-center gap-2 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => setShareGroupIds(sharedGroups.map((g) => g.group.id))}
                          className="text-emerald-700 hover:underline"
                        >
                          Todos
                        </button>
                        {shareGroupIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShareGroupIds([])}
                            className="text-slate-500 hover:underline"
                          >
                            Limpar
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="max-h-32 overflow-y-auto space-y-1">
                    {sharedGroups.map(({ group }) => {
                      const checked = shareGroupIds.includes(group.id);
                      return (
                        <label
                          key={group.id}
                          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                            checked
                              ? 'border-emerald-500 bg-emerald-50/80 text-emerald-950 font-semibold'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          <span className="truncate">{group.name}</span>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleShareGroup(group.id)}
                            className="w-4 h-4 accent-emerald-600 rounded shrink-0"
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. Type: Despesa vs Receita */}
          <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-xl text-xs font-bold">
            <button
              type="button"
              disabled={!canModify}
              onClick={() => setType('expense')}
              className={`py-2 rounded-lg transition-all ${
                type === 'expense'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Despesa
            </button>
            <button
              type="button"
              disabled={!canModify}
              onClick={() => setType('income')}
              className={`py-2 rounded-lg transition-all ${
                type === 'income'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Receita
            </button>
          </div>

          {/* 3. Value (numeric keypad) */}
          <div className="bg-slate-50 rounded-xl border border-slate-200 px-3 py-2">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Valor
            </label>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-lg font-bold text-slate-400">R$</span>
              <input
                type="text"
                inputMode="decimal"
                disabled={!canModify}
                value={amountRaw}
                onChange={(e) => setAmountRaw(e.target.value)}
                placeholder="0,00"
                className="w-full bg-transparent text-3xl font-extrabold text-slate-900 tabular-nums focus:outline-none"
                required
              />
            </div>
          </div>

          {/* 4. Description & Date */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Descrição</label>
              <input
                type="text"
                disabled={!canModify}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex.: Supermercado, Salário..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Data</label>
              <input
                type="date"
                disabled={!canModify}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>
          </div>

          {differentMonthLabel && (
            <div className="rounded-xl bg-sky-50 border border-sky-200 px-3 py-2 text-[11px] font-medium text-sky-900">
              A data selecionada pertence a <strong>{differentMonthLabel}</strong>. Ao confirmar, o app abrirá esse mês para exibir o lançamento.
            </div>
          )}

          {/* Destinatário & Meio de pagamento (opcional) */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="quick-tx-counterparty"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                {type === 'income' ? 'Remetente / Origem' : 'Destinatário / Local'}
              </label>
              <input
                id="quick-tx-counterparty"
                type="text"
                disabled={!canModify}
                value={counterpartyName}
                onChange={(e) => setCounterpartyName(e.target.value)}
                placeholder="Ex.: Maria Silva, Assaí..."
                maxLength={100}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label
                htmlFor="quick-tx-method"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Meio (opcional)
              </label>
              <select
                id="quick-tx-method"
                disabled={!canModify}
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium bg-white text-slate-700"
              >
                <option value="">Não informado</option>
                <option value="Pix">Pix</option>
                <option value="Cartão de Crédito">Cartão de Crédito</option>
                <option value="Cartão de Débito">Cartão de Débito</option>
                <option value="Boleto">Boleto</option>
                <option value="TED">TED</option>
                <option value="DOC">DOC</option>
                <option value="Débito Automático">Débito Automático</option>
                <option value="Transferência">Transferência</option>
                <option value="Dinheiro">Dinheiro</option>
              </select>
            </div>
          </div>

          {editingTransaction &&
            (editingTransaction.counterparty_document ||
              editingTransaction.counterparty_bank ||
              editingTransaction.statement_details) && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 space-y-1 text-[11px]">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Detalhes extraídos do extrato
                </p>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {editingTransaction.counterparty_bank && (
                    <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[10px] font-bold">
                      Banco: {editingTransaction.counterparty_bank}
                    </span>
                  )}
                  {editingTransaction.counterparty_document && (
                    <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 text-[10px] font-semibold tabular-nums">
                      CPF/CNPJ: {editingTransaction.counterparty_document}
                    </span>
                  )}
                </div>
                {editingTransaction.statement_details && (
                  <p className="text-[10.5px] text-slate-600 leading-snug break-words">
                    {editingTransaction.statement_details}
                  </p>
                )}
              </div>
            )}

          {scopedAccounts.length > 0 && (
            <div className="space-y-2">
              <div>
                <label htmlFor="quick-tx-account" className="block text-xs font-semibold text-slate-700 mb-1">
                  Conta / Cartão (opcional)
                </label>
                <select
                  id="quick-tx-account"
                  name="bankAccountId"
                  disabled={!canModify}
                  value={bankAccountId}
                  onChange={(e) => {
                    setBankAccountId(e.target.value);
                    setInstallments(1);
                  }}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-medium bg-white text-slate-700"
                >
                  <option value="">Sem conta/cartão específico</option>
                  {scopedAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.nickname || acc.bank_name}
                      {acc.account_number
                        ? ` (${acc.account_type === 'credit_card' ? 'Final ' : ''}${acc.account_number})`
                        : ''}
                    </option>
                  ))}
                </select>
              </div>

              {!isEditing &&
                type === 'expense' &&
                (() => {
                  const selectedAcc = scopedAccounts.find((a) => a.id === bankAccountId);
                  if (!selectedAcc || selectedAcc.account_type !== 'credit_card') return null;
                  const parsedAmount = parseCurrencyInput(amountRaw);
                  const firstCycle = getInvoiceCycleForDate(
                    date,
                    selectedAcc.closing_day,
                    selectedAcc.due_day
                  );
                  return (
                    <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="quick-tx-installments"
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-950"
                        >
                          <CreditCard className="w-3.5 h-3.5 text-sky-600" />
                          <span>Parcelas no Cartão</span>
                        </label>
                        <select
                          id="quick-tx-installments"
                          value={installments}
                          onChange={(e) => setInstallments(Number(e.target.value) || 1)}
                          className="px-2.5 py-1 rounded-lg border border-sky-200 bg-white text-xs font-bold text-sky-900"
                        >
                          <option value={1}>1x (à vista)</option>
                          {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 18, 24].map((n) => (
                            <option key={n} value={n}>
                              {n}x
                            </option>
                          ))}
                        </select>
                      </div>
                      <p className="text-[10.5px] text-sky-800 leading-snug">
                        1ª parcela entra na <strong>{firstCycle.label}</strong>
                        {installments > 1 && parsedAmount > 0
                          ? ` • ${installments}x de ${formatCurrency(parsedAmount / installments)}`
                          : '.'}
                      </p>
                    </div>
                  );
                })()}
            </div>
          )}

          {/* 4b. Rateio do Grupo (apenas despesas em grupo compartilhado com >= 1 membro) */}
          {isTargetSharedGroup && type === 'expense' && !editingTransaction?.is_settlement && scopedMembers.length > 0 && (
            <div className="rounded-2xl border border-amber-200/90 bg-amber-50/60 p-2.5 space-y-2">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                  <Scale className="w-3.5 h-3.5 text-amber-600" />
                  <span>Rateio do Grupo (quem pagou / dividir entre)</span>
                </span>
                <input
                  type="checkbox"
                  disabled={!canModify}
                  checked={splitEnabled}
                  onChange={(e) => setSplitEnabled(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600 rounded"
                />
              </label>

              {splitEnabled && (
                <div className="space-y-2 pt-1 border-t border-amber-200/70">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="split-paid-by" className="block text-[10.5px] font-bold text-slate-600 mb-1">
                        Pago por
                      </label>
                      <select
                        id="split-paid-by"
                        disabled={!canModify}
                        value={paidByUserId}
                        onChange={(e) => setPaidByUserId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                      >
                        {scopedMembers.map((m) => (
                          <option key={m.user_id} value={m.user_id}>
                            {m.profile.full_name}
                            {m.user_id === user?.id ? ' (Você)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <span className="block text-[10.5px] font-bold text-slate-600 mb-1">
                        Modo de divisão
                      </span>
                      <div className="grid grid-cols-4 gap-1 bg-white p-0.5 rounded-xl border border-slate-200 text-[10px] font-bold">
                        {(
                          [
                            { id: 'equal', label: 'Igual' },
                            { id: 'exact', label: 'R$' },
                            { id: 'percent', label: '%' },
                            { id: 'shares', label: 'Cotas' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={!canModify}
                            onClick={() => setSplitMode(opt.id)}
                            className={`py-1 rounded-lg transition-colors ${
                              splitMode === opt.id
                                ? 'bg-amber-500 text-white'
                                : 'text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="block text-[10.5px] font-bold text-slate-600">
                      Participantes ({splitParticipants.length})
                    </span>
                    <div className="space-y-1 max-h-36 overflow-y-auto">
                      {scopedMembers.map((m) => {
                        const checked = splitParticipants.includes(m.user_id);
                        const previewShare = splitPreview.shares.find((s) => s.userId === m.user_id);
                        return (
                          <div
                            key={m.user_id}
                            className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-xs ${
                              checked
                                ? 'bg-white border-amber-300'
                                : 'bg-white/50 border-slate-200 text-slate-400'
                            }`}
                          >
                            <label className="flex items-center gap-2 min-w-0 cursor-pointer flex-1">
                              <input
                                type="checkbox"
                                disabled={!canModify}
                                checked={checked}
                                onChange={() =>
                                  setSplitParticipants((prev) =>
                                    prev.includes(m.user_id)
                                      ? prev.filter((id) => id !== m.user_id)
                                      : [...prev, m.user_id]
                                  )
                                }
                                className="w-3.5 h-3.5 accent-emerald-600 rounded shrink-0"
                              />
                              <span className="truncate font-semibold text-slate-800">
                                {m.profile.full_name}
                              </span>
                            </label>

                            {checked && splitMode === 'equal' && (
                              <span className="text-[11px] font-bold text-emerald-700 tabular-nums shrink-0">
                                {previewShare ? formatCurrency(previewShare.shareAmount) : 'R$ 0,00'}
                              </span>
                            )}
                            {checked && splitMode === 'exact' && (
                              <input
                                type="text"
                                inputMode="decimal"
                                disabled={!canModify}
                                value={splitExactAmounts[m.user_id] ?? ''}
                                onChange={(e) =>
                                  setSplitExactAmounts((p) => ({ ...p, [m.user_id]: e.target.value }))
                                }
                                placeholder="0,00"
                                className="w-20 px-2 py-1 rounded-lg border border-slate-200 text-xs text-right tabular-nums"
                              />
                            )}
                            {checked && splitMode === 'percent' && (
                              <input
                                type="text"
                                inputMode="decimal"
                                disabled={!canModify}
                                value={splitPercents[m.user_id] ?? ''}
                                onChange={(e) =>
                                  setSplitPercents((p) => ({ ...p, [m.user_id]: e.target.value }))
                                }
                                placeholder="%"
                                className="w-16 px-2 py-1 rounded-lg border border-slate-200 text-xs text-right tabular-nums"
                              />
                            )}
                            {checked && splitMode === 'shares' && (
                              <input
                                type="text"
                                inputMode="decimal"
                                disabled={!canModify}
                                value={splitWeights[m.user_id] ?? '1'}
                                onChange={(e) =>
                                  setSplitWeights((p) => ({ ...p, [m.user_id]: e.target.value }))
                                }
                                placeholder="Cotas"
                                className="w-16 px-2 py-1 rounded-lg border border-slate-200 text-xs text-right tabular-nums"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {splitPreview.error ? (
                    <p className="text-[10.5px] font-semibold text-rose-600">{splitPreview.error}</p>
                  ) : splitPreview.shares.length > 0 ? (
                    <p className="text-[10.5px] font-semibold text-emerald-800">
                      Prévia: {splitPreview.shares.length} participante(s) dividindo{' '}
                      {formatCurrency(parsedAmount)}.
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          )}

          {/* 5. Category Icon Grid */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-slate-700">Categoria</label>
              {canModify &&
                (destination === 'personal' || isGroupAdmin || isSuperAdmin) && (
                  <button
                    type="button"
                    onClick={() => setShowNewCategory((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{showNewCategory ? 'Fechar' : 'Nova categoria'}</span>
                  </button>
                )}
            </div>

            {showNewCategory && (
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-2.5 space-y-2">
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    maxLength={32}
                    placeholder="Nome (ex.: Carnes, Bebidas, Ingresso...)"
                    className="flex-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="button"
                    disabled={creatingCategory}
                    onClick={async () => {
                      if (!newCategoryName.trim()) {
                        showToast('Digite o nome da nova categoria.', 'error');
                        return;
                      }
                      setCreatingCategory(true);
                      try {
                        const created = await createCategoryForSpace(
                          targetSpaceGroupId,
                          newCategoryName.trim(),
                          type,
                          newCategoryIcon
                        );
                        setScopedCategories((prev) =>
                          [...prev, created].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
                        );
                        setCategoryId(created.id);
                        setNewCategoryName('');
                        setShowNewCategory(false);
                      } catch (err) {
                        showToast(
                          err instanceof Error ? err.message : 'Erro ao criar categoria.',
                          'error'
                        );
                      } finally {
                        setCreatingCategory(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold shrink-0"
                  >
                    {creatingCategory ? '...' : 'Criar'}
                  </button>
                </div>
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                  {CATEGORY_ICON_OPTIONS.slice(0, 14).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.label}
                      onClick={() => setNewCategoryIcon(opt.id)}
                      className={`p-1.5 rounded-lg border shrink-0 ${
                        newCategoryIcon === opt.id
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-white text-slate-500'
                      }`}
                    >
                      <CategoryIcon name={opt.id} className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 max-h-40 overflow-y-auto pr-0.5">
              {filteredCategories.map((cat) => {
                const selected = categoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    disabled={!canModify}
                    onClick={() => setCategoryId(cat.id)}
                    className={`flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl border text-center transition-all ${
                      selected
                        ? type === 'expense'
                          ? 'border-rose-500 bg-rose-50 text-rose-700'
                          : 'border-emerald-500 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <CategoryIcon name={cat.icon} className="w-4 h-4" />
                    <span className="text-[11px] font-medium truncate w-full">{cat.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </form>
        </div>

        {/* 3. Always-visible Sticky Footer */}
        {(canModify || submitError) && (
          <div className="shrink-0 px-5 py-3.5 pb-safe border-t border-slate-200 bg-white shadow-[0_-4px_16px_rgba(15,23,42,0.06)] space-y-2">
            {submitError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700">
                {submitError}
              </div>
            )}
            {canModify && confirmDelete && isEditing ? (
              <div className="flex items-center justify-between gap-2 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2.5">
                <span className="text-xs font-semibold text-rose-800">
                  Confirmar exclusão deste lançamento?
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setConfirmDelete(false)}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleDelete}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                  >
                    {submitting ? 'Excluindo...' : 'Sim, excluir'}
                  </button>
                </div>
              </div>
            ) : (
              canModify && (
                <div className="flex items-center gap-2">
                  {isEditing && (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      disabled={submitting || scanning}
                      aria-label="Excluir lançamento"
                      className="px-3.5 py-3.5 rounded-2xl bg-rose-50 text-rose-600 hover:bg-rose-100 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Excluir</span>
                    </button>
                  )}
                  <button
                    type="submit"
                    form="quick-tx-form"
                    disabled={submitting || scanning}
                    className="flex-1 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-sm transition-all shadow-md shadow-emerald-600/20"
                  >
                    {scanning
                      ? 'Lendo comprovante com IA...'
                      : submitting
                      ? 'Salvando no banco...'
                      : isEditing
                      ? 'Salvar Alterações'
                      : pendingReceiptDataUrl
                      ? 'Salvar Lançamento + Foto'
                      : 'Salvar Lançamento'}
                  </button>
                </div>
              )
            )}
          </div>
        )}
      </div>

      {lightboxOpen && (pendingReceiptDataUrl || existingReceiptUrl) && (
        <ReceiptViewerModal
          imageUrl={pendingReceiptDataUrl || existingReceiptUrl}
          title={description || 'Comprovante'}
          subtitle={amountRaw ? `R$ ${amountRaw}` : undefined}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </div>
  );
}
