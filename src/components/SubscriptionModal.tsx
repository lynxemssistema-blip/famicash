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
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDateBR } from '../lib/format';
import {
  BILLING_PLANS,
  formatCpfCnpj,
  isValidCpfCnpj,
  PRO_ANNUAL_DISCOUNT_PERCENT,
  PRO_MONTHLY_PRICE,
  PRO_YEARLY_MONTHLY_EQUIV,
  PRO_YEARLY_PRICE,
  PRO_YEARLY_SAVINGS,
} from '../lib/plans';
import {
  cancelAsaasSubscription,
  checkAsaasSubscriptionStatus,
  createAsaasSubscription,
  type AsaasCheckoutResult,
} from '../services/asaasService';
import type { BillingPlanKey } from '../types/database';

interface SubscriptionModalProps {
  open: boolean;
  initialPlan?: BillingPlanKey;
  reason?: string | null;
  onClose: () => void;
}

export function SubscriptionModal({
  open,
  initialPlan = 'pro_yearly',
  reason = null,
  onClose,
}: SubscriptionModalProps) {
  const { mode, profile, isPro, isSuperAdmin, refreshProfile, showToast } = useApp();

  const [selectedPlan, setSelectedPlan] = useState<BillingPlanKey>(initialPlan);
  const [billingType, setBillingType] = useState<'PIX' | 'CREDIT_CARD'>('PIX');
  const [cpfCnpj, setCpfCnpj] = useState('');
  const [phone, setPhone] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [checkout, setCheckout] = useState<AsaasCheckoutResult | null>(null);
  const [copiedPix, setCopiedPix] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedPlan(initialPlan);
    setErrorMsg(null);
    setCheckout(null);
    setConfirmCancel(false);
  }, [open, initialPlan]);

  if (!open) return null;

  const planOption = BILLING_PLANS[selectedPlan];
  const hasAsaasSub = Boolean(profile?.asaas_subscription_id);
  const statusLabel =
    profile?.plan_status === 'past_due'
      ? 'Pagamento em atraso'
      : profile?.plan_status === 'pending'
      ? 'Aguardando pagamento'
      : profile?.plan_status === 'canceled'
      ? 'Renovação cancelada'
      : 'Ativo';

  async function handleStartCheckout(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (mode === 'demo') {
      showToast('No Modo Demonstração todos os recursos Pro já estão liberados para testes!', 'info');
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
      });
      setCheckout(res);
      await refreshProfile();
      showToast(
        billingType === 'PIX'
          ? 'QR Code Pix gerado! Pague para liberar o Pro na hora.'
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

  async function handleCheckStatus() {
    if (mode === 'demo') {
      showToast('Modo Demonstração ativo.', 'info');
      return;
    }
    setCheckingStatus(true);
    setErrorMsg(null);
    try {
      const res = await checkAsaasSubscriptionStatus();
      await refreshProfile();
      const paid = res.profile?.plan_tier === 'pro' && res.profile?.plan_status === 'active';
      if (paid) {
        showToast('Pagamento confirmado! FamiCash Pro ativado na sua conta.');
        setCheckout(null);
      } else {
        showToast(
          `Status atual: ${res.latestPaymentStatus || res.profile?.plan_status || 'Aguardando pagamento'}.`,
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
    setCanceling(true);
    setErrorMsg(null);
    try {
      await cancelAsaasSubscription();
      await refreshProfile();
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
        className="w-full max-w-md max-h-[92dvh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="shrink-0 px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2 bg-gradient-to-r from-emerald-950 to-slate-900 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <Crown className="w-5 h-5 text-amber-300" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold truncate">FamiCash Pro & Planos</h2>
              <p className="text-[11px] text-emerald-200/80 truncate">
                {isSuperAdmin
                  ? 'Acesso Super Admin ilimitado'
                  : isPro
                  ? 'Plano Pro ativo na sua conta'
                  : 'Versão Grátis ativa • Evolua para o Pro'}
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

          {/* Current Subscription Status Card */}
          <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Seu plano atual
                </p>
                <p className="text-sm font-extrabold text-slate-900">
                  {isSuperAdmin
                    ? 'Super Admin (Total)'
                    : isPro
                    ? 'FamiCash Pro'
                    : 'Versão Grátis'}
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  isPro
                    ? 'bg-emerald-100 text-emerald-800'
                    : profile?.plan_status === 'past_due'
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-slate-200 text-slate-800'
                }`}
              >
                {statusLabel}
              </span>
            </div>

            {profile?.plan_expires_at && (
              <p className="text-[11px] text-slate-600">
                Validade / próxima renovação: <strong>{formatDateBR(profile.plan_expires_at)}</strong>
              </p>
            )}

            {hasAsaasSub && mode !== 'demo' && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={checkingStatus}
                  onClick={handleCheckStatus}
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

          {/* Pix / Card Active Checkout Result */}
          {checkout ? (
            <div className="rounded-3xl border-2 border-emerald-500 bg-emerald-50/50 p-4 space-y-3 text-center">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                  <Sparkles className="w-3 h-3" />
                  <span>{BILLING_PLANS[checkout.plan]?.title ?? 'Assinatura FamiCash Pro'}</span>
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
                  onClick={handleCheckStatus}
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
              {/* Plan Selector Cards */}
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
                      Sai a <strong>{formatCurrency(PRO_YEARLY_MONTHLY_EQUIV)}/mês</strong> (economize{' '}
                      {formatCurrency(PRO_YEARLY_SAVINGS)})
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

              {/* Pro Benefits Summary */}
              <div className="rounded-2xl bg-slate-50 border border-slate-200/70 p-3 space-y-1.5 text-[11px] text-slate-700">
                <p className="font-bold text-slate-900">Incluído no FamiCash Pro:</p>
                <div className="grid grid-cols-1 gap-1">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    Grupos ilimitados (família, churrascos, festas, viagens e eventos)
                  </span>
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    Câmera com IA para ler notinhas + foto salva na nuvem
                  </span>
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    Conciliação bancária e cartões (OFX, CSV e PDF com IA)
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
