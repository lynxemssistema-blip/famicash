import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Crown,
  ExternalLink,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDateBR } from '../lib/format';
import {
  BILLING_PLANS,
  EVENT_PASS_PACKAGES,
  formatCpfCnpj,
  getEffectiveGroupMaxMembers,
  getGroupPlanTierLabel,
  GROUP_ANNUAL_DISCOUNT_PERCENT,
  GROUP_PACKAGES,
  isGroupBillingPlan,
  isGroupPlanActive,
  isOneTimeBillingPlan,
  isValidCpfCnpj,
  PRO_ANNUAL_DISCOUNT_PERCENT,
  PRO_MONTHLY_PRICE,
  PRO_YEARLY_MONTHLY_EQUIV,
  PRO_YEARLY_PRICE,
  PRO_YEARLY_SAVINGS,
} from '../lib/plans';
import { formatBrPhoneInput } from '../lib/phone';
import {
  cancelAsaasSubscription,
  checkAsaasSubscriptionStatus,
  createAsaasSubscription,
  type AsaasCheckoutResult,
} from '../services/asaasService';
import type { BillingPlanKey, PlanStatus } from '../types/database';

interface SubscriptionModalProps {
  open: boolean;
  initialPlan?: BillingPlanKey;
  initialGroupId?: string | null;
  reason?: string | null;
  onClose: () => void;
}

function formatStatusLabel(status: PlanStatus | undefined): string {
  if (status === 'past_due') return 'Pagamento em atraso';
  if (status === 'pending') return 'Aguardando pagamento';
  if (status === 'canceled') return 'Renovação cancelada';
  return 'Ativo';
}

export function SubscriptionModal({
  open,
  initialPlan = 'pro_yearly',
  initialGroupId = null,
  reason = null,
  onClose,
}: SubscriptionModalProps) {
  const {
    mode,
    profile,
    workspace,
    sharedGroups,
    isSharedGroup,
    isPersonalPro,
    isGroupPro,
    isSuperAdmin,
    refreshProfile,
    refreshGroups,
    showToast,
  } = useApp();

  const [scopeTab, setScopeTab] = useState<'group' | 'personal'>(() =>
    isGroupBillingPlan(initialPlan) ? 'group' : 'personal'
  );
  const [groupCycle, setGroupCycle] = useState<'yearly' | 'monthly' | 'event'>(() =>
    initialPlan.startsWith('event_') ? 'event' : initialPlan.endsWith('_monthly') ? 'monthly' : 'yearly'
  );
  const [selectedPlan, setSelectedPlan] = useState<BillingPlanKey>(initialPlan);
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [billingType, setBillingType] = useState<'PIX' | 'CREDIT_CARD'>('PIX');
  const [cpfCnpj, setCpfCnpj] = useState('');
  const [phone, setPhone] = useState(() => formatBrPhoneInput(profile?.phone ?? ''));

  const [submitting, setSubmitting] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [checkout, setCheckout] = useState<AsaasCheckoutResult | null>(null);
  const [copiedPix, setCopiedPix] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const isGrp = isGroupBillingPlan(initialPlan);
    setScopeTab(isGrp ? 'group' : 'personal');
    setGroupCycle(
      initialPlan.startsWith('event_')
        ? 'event'
        : initialPlan.endsWith('_monthly')
        ? 'monthly'
        : 'yearly'
    );
    if (profile?.phone && !phone) {
      setPhone(formatBrPhoneInput(profile.phone));
    }
    setSelectedPlan(initialPlan);
    const defaultGrpId =
      initialGroupId ||
      (workspace.type === 'group' && isSharedGroup ? workspace.group.id : sharedGroups[0]?.group.id ?? '');
    setSelectedGroupId(defaultGrpId);
    setErrorMsg(null);
    setCheckout(null);
    setConfirmCancel(false);
  }, [open, initialPlan, initialGroupId, workspace, isSharedGroup, sharedGroups]);

  if (!open) return null;

  const targetGroupItem = sharedGroups.find((g) => g.group.id === selectedGroupId) ?? sharedGroups[0] ?? null;
  const targetGroup = targetGroupItem?.group ?? null;

  const planOption = BILLING_PLANS[selectedPlan];
  const hasPersonalSub = Boolean(profile?.asaas_subscription_id);
  const hasGroupSub = Boolean(targetGroup?.asaas_subscription_id);

  function handleScopeSwitch(nextScope: 'group' | 'personal') {
    setScopeTab(nextScope);
    setConfirmCancel(false);
    setErrorMsg(null);
    if (nextScope === 'group' && !isGroupBillingPlan(selectedPlan)) {
      setSelectedPlan(groupCycle === 'yearly' ? 'group_5_yearly' : 'group_5_monthly');
    } else if (nextScope === 'personal' && isGroupBillingPlan(selectedPlan)) {
      setSelectedPlan('pro_yearly');
    }
  }

  function handleCycleSwitch(nextCycle: 'yearly' | 'monthly' | 'event') {
    setGroupCycle(nextCycle);
    if (nextCycle === 'event') {
      setSelectedPlan(selectedPlan === 'event_50_once' ? 'event_50_once' : 'event_15_once');
      return;
    }
    const pkg =
      GROUP_PACKAGES.find((p) => p.monthlyKey === selectedPlan || p.yearlyKey === selectedPlan) ??
      GROUP_PACKAGES[1];
    setSelectedPlan(nextCycle === 'yearly' ? pkg.yearlyKey : pkg.monthlyKey);
  }

  async function handleStartCheckout(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (mode === 'demo') {
      showToast('No Modo Demonstração todos os recursos Pro já estão liberados para testes!', 'info');
      return;
    }

    if (scopeTab === 'group' && !targetGroup) {
      setErrorMsg('Crie ou participe de um grupo compartilhado antes de assinar um pacote de grupo.');
      return;
    }

    if (!isValidCpfCnpj(cpfCnpj)) {
      setErrorMsg('Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await createAsaasSubscription({
        plan: selectedPlan,
        billingType,
        cpfCnpj,
        phone: phone.trim() || undefined,
        groupId: scopeTab === 'group' && targetGroup ? targetGroup.id : undefined,
      });
      setCheckout(res);
      await Promise.all([refreshProfile(), refreshGroups()]);
      showToast(
        billingType === 'PIX'
          ? 'QR Code Pix gerado! Pague para liberar na hora.'
          : 'Assinatura gerada! Conclua o pagamento no checkout Asaas.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao gerar cobrança no Asaas.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCheckStatus(overrideGroupId?: string | null) {
    if (mode === 'demo') {
      showToast('Modo Demonstração ativo.', 'info');
      return;
    }
    const gid =
      overrideGroupId !== undefined
        ? overrideGroupId
        : scopeTab === 'group' && targetGroup
        ? targetGroup.id
        : null;
    setCheckingStatus(true);
    setErrorMsg(null);
    try {
      const res = await checkAsaasSubscriptionStatus(gid);
      await Promise.all([refreshProfile(), refreshGroups()]);
      const paid = gid
        ? Boolean(res.group?.plan_tier && res.group.plan_tier !== 'free' && res.group.plan_status === 'active')
        : Boolean(res.profile?.plan_tier === 'pro' && res.profile?.plan_status === 'active');
      if (paid) {
        showToast(
          gid
            ? `Pagamento confirmado! Pacote ${getGroupPlanTierLabel(res.group?.plan_tier)} ativado no grupo!`
            : 'Pagamento confirmado! FamiCash Pro ativado na sua conta.'
        );
        setCheckout(null);
      } else {
        showToast(
          `Status atual: ${
            res.latestPaymentStatus ||
            (gid ? res.group?.plan_status : res.profile?.plan_status) ||
            'Aguardando pagamento'
          }.`,
          'info'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível verificar o status agora.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setCheckingStatus(false);
    }
  }

  async function handleCancelSubscription() {
    if (mode === 'demo') return;
    const gid = scopeTab === 'group' && targetGroup ? targetGroup.id : null;
    setCanceling(true);
    setErrorMsg(null);
    try {
      await cancelAsaasSubscription(gid);
      await Promise.all([refreshProfile(), refreshGroups()]);
      setConfirmCancel(false);
      showToast('Renovação automática cancelada.', 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível cancelar a assinatura.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setCanceling(false);
    }
  }

  async function handleCopyPix(payload: string) {
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedPix(true);
      showToast('Código Pix Copia e Cola copiado!');
      window.setTimeout(() => setCopiedPix(false), 2500);
    } catch {
      showToast('Selecione e copie o código manualmente.', 'error');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[92dvh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="shrink-0 px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2 bg-gradient-to-r from-emerald-950 to-slate-900 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <Crown className="w-5 h-5 text-amber-300" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold truncate">Planos &amp; Pacotes FamiCash</h2>
              <p className="text-[10.5px] text-emerald-200/80 truncate">
                {isSuperAdmin
                  ? 'Acesso Super Admin ilimitado'
                  : isPersonalPro || isGroupPro
                  ? 'Upgrades e passes avulsos via Asaas'
                  : 'Individual Pro, Pacotes (2–50p) ou Passe Evento'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar assinatura"
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {reason && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed">
              <strong>Recurso Pro:</strong> {reason}
            </div>
          )}

          {/* Equal scope switcher for Free and Paid users */}
          {!checkout && (
            <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-2xl text-xs font-bold">
              <button
                type="button"
                onClick={() => handleScopeSwitch('group')}
                className={`py-2.5 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
                  scopeTab === 'group'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <Users className="w-3.5 h-3.5 text-emerald-600" />
                <span>Pacotes de Grupo</span>
              </button>
              <button
                type="button"
                onClick={() => handleScopeSwitch('personal')}
                className={`py-2.5 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
                  scopeTab === 'personal'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <Crown className="w-3.5 h-3.5 text-amber-500" />
                <span>Pro Individual</span>
              </button>
            </div>
          )}

          {/* Active Status Card */}
          {scopeTab === 'group' ? (
            <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2.5">
              {sharedGroups.length > 0 ? (
                <>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Grupo selecionado para o pacote
                    </label>
                    <select
                      value={targetGroup?.id ?? ''}
                      onChange={(e) => {
                        setSelectedGroupId(e.target.value);
                        setConfirmCancel(false);
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      {sharedGroups.map((item) => (
                        <option key={item.group.id} value={item.group.id}>
                          {item.group.name} • {getGroupPlanTierLabel(item.group.plan_tier)}
                        </option>
                      ))}
                    </select>
                  </div>

                  {targetGroup && (
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div>
                        <p className="text-xs font-extrabold text-slate-900">
                          {getGroupPlanTierLabel(targetGroup.plan_tier)}
                        </p>
                        <p className="text-[11px] text-slate-600">
                          Limite ativo:{' '}
                          <strong>{getEffectiveGroupMaxMembers(targetGroup, mode)} pessoas</strong>
                          {targetGroup.plan_expires_at && (
                            <> • Validade: <strong>{formatDateBR(targetGroup.plan_expires_at)}</strong></>
                          )}
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                          isGroupPlanActive(targetGroup, mode)
                            ? 'bg-emerald-100 text-emerald-800'
                            : targetGroup.plan_status === 'past_due'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-slate-200 text-slate-800'
                        }`}
                      >
                        {formatStatusLabel(targetGroup.plan_status)}
                      </span>
                    </div>
                  )}

                  {hasGroupSub && mode !== 'demo' && targetGroup && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={checkingStatus}
                        onClick={() => handleCheckStatus(targetGroup.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <RefreshCw className={`w-3 h-3 ${checkingStatus ? 'animate-spin' : ''}`} />
                        <span>Verificar status do grupo</span>
                      </button>

                      {targetGroup.plan_status !== 'canceled' && (
                        confirmCancel ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={canceling}
                              onClick={handleCancelSubscription}
                              className="px-2.5 py-1.5 rounded-xl bg-rose-600 text-white text-[11px] font-bold"
                            >
                              {canceling ? '...' : 'Confirmar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmCancel(false)}
                              className="px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px] font-semibold text-slate-600"
                            >
                              Voltar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmCancel(true)}
                            className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                          >
                            Cancelar pacote
                          </button>
                        )
                      )}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-xs text-slate-600">
                  Você ainda não participa de nenhum grupo compartilhado. Crie um grupo em{' '}
                  <strong>Grupo / Conta</strong> para contratar um pacote de 2, 5, 15 ou 50 pessoas.
                </p>
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Sua conta individual
                  </p>
                  <p className="text-sm font-extrabold text-slate-900">
                    {isSuperAdmin
                      ? 'Super Admin (Total)'
                      : isPersonalPro
                      ? 'FamiCash Pro Individual'
                      : 'Versão Grátis'}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                    isPersonalPro
                      ? 'bg-emerald-100 text-emerald-800'
                      : profile?.plan_status === 'past_due'
                      ? 'bg-rose-100 text-rose-800'
                      : 'bg-slate-200 text-slate-800'
                  }`}
                >
                  {formatStatusLabel(profile?.plan_status)}
                </span>
              </div>

              {profile?.plan_expires_at && (
                <p className="text-[11px] text-slate-600">
                  Validade / próxima renovação:{' '}
                  <strong>{formatDateBR(profile.plan_expires_at)}</strong>
                </p>
              )}

              {hasPersonalSub && mode !== 'demo' && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={checkingStatus}
                    onClick={() => handleCheckStatus(null)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <RefreshCw className={`w-3 h-3 ${checkingStatus ? 'animate-spin' : ''}`} />
                    <span>Verificar status no Asaas</span>
                  </button>

                  {profile?.plan_status !== 'canceled' && (
                    confirmCancel ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={canceling}
                          onClick={handleCancelSubscription}
                          className="px-2.5 py-1.5 rounded-xl bg-rose-600 text-white text-[11px] font-bold"
                        >
                          {canceling ? '...' : 'Confirmar cancelamento'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmCancel(false)}
                          className="px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px] font-semibold text-slate-600"
                        >
                          Voltar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmCancel(true)}
                        className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                      >
                        Cancelar renovação
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          )}

          {/* Pix / Card Active Checkout Result */}
          {checkout ? (
            <div className="rounded-3xl border-2 border-emerald-500 bg-emerald-50/50 p-4 space-y-3 text-center">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                  <Sparkles className="w-3 h-3" />
                  <span>{BILLING_PLANS[checkout.plan]?.title ?? 'Assinatura FamiCash'}</span>
                </span>
                <p className="text-lg font-extrabold text-slate-900">
                  {formatCurrency(checkout.value)}
                </p>
              </div>

              {checkout.pixQrCode ? (
                <div className="space-y-3">
                  {checkout.pixQrCode.encodedImage && (
                    <img
                      src={`data:image/png;base64,${checkout.pixQrCode.encodedImage}`}
                      alt="QR Code Pix Asaas"
                      className="w-44 h-44 mx-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xs"
                    />
                  )}
                  <div className="bg-white rounded-xl border border-slate-200 p-2 text-left">
                    <p className="text-[10px] font-bold uppercase text-slate-400 mb-1">
                      Pix Copia e Cola
                    </p>
                    <p className="text-[11px] font-mono text-slate-700 break-all line-clamp-2">
                      {checkout.pixQrCode.payload}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyPix(checkout.pixQrCode?.payload ?? '')}
                    className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    {copiedPix ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedPix ? 'Código Pix copiado!' : 'Copiar código Pix'}</span>
                  </button>
                </div>
              ) : (
                checkout.invoiceUrl && (
                  <a
                    href={checkout.invoiceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Abrir Checkout Seguro Asaas</span>
                  </a>
                )
              )}

              <div className="pt-1 flex flex-col gap-2">
                <button
                  type="button"
                  disabled={checkingStatus}
                  onClick={() => handleCheckStatus(checkout.groupId ?? null)}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  {checkingStatus ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>Já paguei — Verificar ativação</span>
                </button>
                {checkout.invoiceUrl && checkout.pixQrCode && (
                  <a
                    href={checkout.invoiceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-semibold text-emerald-800 hover:underline inline-flex items-center justify-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Ver fatura completa no Asaas</span>
                  </a>
                )}
              </div>
            </div>
          ) : (
            <form onSubmit={handleStartCheckout} className="space-y-4">
              {scopeTab === 'group' ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="text-xs font-bold text-slate-700">
                      Modalidade do grupo
                    </label>
                    <div className="inline-flex bg-slate-100 p-0.5 rounded-xl text-[10.5px] font-bold">
                      <button
                        type="button"
                        onClick={() => handleCycleSwitch('monthly')}
                        className={`px-2 py-1 rounded-lg transition-all ${
                          groupCycle === 'monthly'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-500'
                        }`}
                      >
                        Mensal
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCycleSwitch('yearly')}
                        className={`px-2 py-1 rounded-lg transition-all ${
                          groupCycle === 'yearly'
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'text-emerald-700'
                        }`}
                      >
                        Anual ({GROUP_ANNUAL_DISCOUNT_PERCENT}% OFF)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCycleSwitch('event')}
                        className={`px-2 py-1 rounded-lg transition-all ${
                          groupCycle === 'event'
                            ? 'bg-amber-500 text-white shadow-xs'
                            : 'text-amber-700'
                        }`}
                      >
                        Passe Evento
                      </button>
                    </div>
                  </div>

                  {groupCycle === 'event' ? (
                    <div className="space-y-2">
                      <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                        <strong>Pagamento único (sem renovação automática):</strong> libera o grupo e todos os recursos Pro (Notinha IA, Rateio + Pix e WhatsApp) por <strong>30 dias</strong>.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {EVENT_PASS_PACKAGES.map((evt) => {
                          const isSelected = selectedPlan === evt.key;
                          return (
                            <button
                              key={evt.key}
                              type="button"
                              onClick={() => setSelectedPlan(evt.key)}
                              className={`text-left p-3 rounded-2xl border-2 transition-all ${
                                isSelected
                                  ? 'border-amber-500 bg-amber-50/70 shadow-sm'
                                  : 'border-slate-200 bg-white hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1 mb-1">
                                <span className="text-xs font-extrabold text-slate-900">
                                  {evt.shortTitle}
                                </span>
                                <span className="px-1.5 py-0.5 rounded-full text-[9px] font-extrabold bg-amber-500 text-white">
                                  30 DIAS AVULSO
                                </span>
                              </div>
                              <p className="text-base font-extrabold text-amber-700 tabular-nums leading-tight">
                                {formatCurrency(evt.price)}
                                <span className="text-[11px] font-semibold text-slate-500"> único</span>
                              </p>
                              <p className="text-[10px] text-slate-600 mt-1">{evt.description}</p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {GROUP_PACKAGES.map((pkg) => {
                        const planKey = groupCycle === 'yearly' ? pkg.yearlyKey : pkg.monthlyKey;
                        const isSelected = selectedPlan === planKey;
                        return (
                          <button
                            key={pkg.tier}
                            type="button"
                            onClick={() => setSelectedPlan(planKey)}
                            className={`text-left p-3 rounded-2xl border-2 transition-all ${
                              isSelected
                                ? 'border-emerald-600 bg-emerald-50/70 shadow-sm'
                                : 'border-slate-200 bg-white hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className="text-xs font-extrabold text-slate-900">
                                {pkg.title}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold ${
                                  groupCycle === 'yearly'
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {groupCycle === 'yearly'
                                  ? `${GROUP_ANNUAL_DISCOUNT_PERCENT}% OFF`
                                  : `Até ${pkg.maxMembers}p`}
                              </span>
                            </div>
                            <p className="text-base font-extrabold text-emerald-700 tabular-nums leading-tight">
                              {formatCurrency(
                                groupCycle === 'yearly' ? pkg.yearlyPrice : pkg.monthlyPrice
                              )}
                              <span className="text-[11px] font-semibold text-slate-500">
                                {groupCycle === 'yearly' ? '/ano' : '/mês'}
                              </span>
                            </p>
                            <p className="text-[10px] text-slate-600 mt-0.5">
                              {groupCycle === 'yearly'
                                ? `${formatCurrency(pkg.yearlyMonthlyEquiv)}/mês • economize ${formatCurrency(
                                    pkg.yearlySavings
                                  )}`
                                : `Até ${pkg.maxMembers} pessoas • ${formatCurrency(
                                    pkg.yearlyMonthlyEquiv
                                  )}/mês no anual`}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700">
                    Escolha seu ciclo de assinatura Pro
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSelectedPlan('pro_yearly')}
                      className={`relative text-left p-3.5 rounded-2xl border-2 transition-all ${
                        selectedPlan === 'pro_yearly'
                          ? 'border-emerald-600 bg-emerald-50/60 shadow-sm'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold mb-1.5">
                        {PRO_ANNUAL_DISCOUNT_PERCENT}% OFF • Melhor opção
                      </span>
                      <p className="text-xs font-bold text-slate-900">Plano Anual</p>
                      <p className="text-lg font-extrabold text-emerald-700 tabular-nums leading-tight mt-0.5">
                        {formatCurrency(PRO_YEARLY_PRICE)}
                        <span className="text-[11px] font-semibold text-slate-500">/ano</span>
                      </p>
                      <p className="text-[11px] text-slate-600 mt-1">
                        Sai a <strong>{formatCurrency(PRO_YEARLY_MONTHLY_EQUIV)}/mês</strong>{' '}
                        (economize {formatCurrency(PRO_YEARLY_SAVINGS)})
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedPlan('pro_monthly')}
                      className={`text-left p-3.5 rounded-2xl border-2 transition-all ${
                        selectedPlan === 'pro_monthly'
                          ? 'border-emerald-600 bg-emerald-50/60 shadow-sm'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span className="inline-block px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold mb-1.5">
                        Flexível
                      </span>
                      <p className="text-xs font-bold text-slate-900">Plano Mensal</p>
                      <p className="text-lg font-extrabold text-slate-900 tabular-nums leading-tight mt-0.5">
                        {formatCurrency(PRO_MONTHLY_PRICE)}
                        <span className="text-[11px] font-semibold text-slate-500">/mês</span>
                      </p>
                      <p className="text-[11px] text-slate-600 mt-1">
                        Cobrança mensal sem fidelidade. Cancele quando quiser.
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {/* Included Features Summary — Identical options for Free/Paid & Group packages */}
              <div className="rounded-2xl bg-slate-50 border border-slate-200/70 p-3 space-y-1.5 text-[11px] text-slate-700">
                <p className="font-bold text-slate-900">
                  {scopeTab === 'group'
                    ? 'Liberado para todos os membros do grupo:'
                    : 'Incluído no FamiCash Pro:'}
                </p>
                <div className="grid grid-cols-1 gap-1">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    Mesmas opções completas tanto para quem começa no Grátis quanto no Pago
                  </span>
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    Rateio inteligente + Pix Copia e Cola + Assistente ilimitado no WhatsApp
                  </span>
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    Câmera com IA para ler notinhas + foto salva na nuvem
                  </span>
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    Conciliação bancária e cartões (OFX, CSV, PDF e ZIP com senha)
                  </span>
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    Relatórios por categoria e descrição em PDF e Excel
                  </span>
                </div>
              </div>

              {/* Payment Method */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">Forma de pagamento</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBillingType('PIX')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                      billingType === 'PIX'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <QrCode className="w-4 h-4" />
                    <span>Pix na hora</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingType('CREDIT_CARD')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                      billingType === 'CREDIT_CARD'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>Cartão de Crédito</span>
                  </button>
                </div>
              </div>

              {/* CPF/CNPJ & Phone */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    CPF ou CNPJ *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={cpfCnpj}
                    onChange={(e) => setCpfCnpj(formatCpfCnpj(e.target.value))}
                    placeholder="000.000.000-00"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    WhatsApp (opcional)
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="(11) 99999-9999"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {errorMsg && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700 font-medium">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Crown className="w-4 h-4 text-amber-200" />
                )}
                <span>
                  {submitting
                    ? 'Gerando cobrança...'
                    : isOneTimeBillingPlan(selectedPlan)
                    ? `Ativar ${planOption.title} (${formatCurrency(planOption.price)})`
                    : `Assinar ${planOption.title} (${formatCurrency(planOption.price)})`}
                </span>
              </button>

              <p className="text-[10px] text-center text-slate-400 flex items-center justify-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>Pagamento processado com segurança pelo Asaas • Cliente grupo famicash</span>
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
