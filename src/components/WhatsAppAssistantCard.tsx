import { useEffect, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MessageCircle,
  Mic,
  Send,
  ShieldCheck,
  Sparkles,
  Unlink,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  formatBrPhoneDisplay,
  formatBrPhoneInput,
  isValidBrPhone,
  normalizeBrPhoneE164,
} from '../lib/phone';
import {
  getWhatsAppAssistantStatus,
  sendWhatsAppTestMessage,
  startWhatsAppLink,
  unlinkWhatsAppAssistant,
  updateWhatsAppPreferences,
  verifyWhatsAppCodeInApp,
} from '../services/whatsappAssistantService';
import type { WhatsAppLinkStatus } from '../types/database';

export function WhatsAppAssistantCard() {
  const { mode, profile, sharedGroups, isPro, refreshWhatsAppLinkBadge, showToast } = useApp();

  const [status, setStatus] = useState<WhatsAppLinkStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [phoneInput, setPhoneInput] = useState(() =>
    formatBrPhoneInput(profile?.phone ?? '')
  );
  const [pendingCode, setPendingCode] = useState<{ code: string; waLink: string } | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    if (profile?.phone && !phoneInput) {
      setPhoneInput(formatBrPhoneInput(profile.phone));
    }
  }, [profile?.phone, phoneInput]);

  useEffect(() => {
    let active = true;
    if (mode === 'demo') {
      const demoPhone = normalizeBrPhoneE164(profile?.phone || '31995574906') || '5531995574906';
      setStatus({
        linked: true,
        verified: true,
        enabled: true,
        phone_e164: demoPhone,
        bot_phone: '5531999990000',
        bot_instance: 'Lynx EMS Sistema (Demo)',
        default_space_type: 'personal',
        default_group_id: null,
        alert_due_bills: true,
        alert_thermometer: true,
        alert_group_splits: true,
        alert_weekly_summary: false,
        verified_at: new Date().toISOString(),
        pending_code_expires_at: null,
        monthly_ai_count: 1,
        recent_logs: [],
      });
      setLoading(false);
      return;
    }

    setLoading(true);
    getWhatsAppAssistantStatus()
      .then((loaded) => {
        if (!active) return;
        setStatus(loaded);
        if (loaded.phone_e164) {
          setPhoneInput(formatBrPhoneInput(loaded.phone_e164));
        }
      })
      .catch(() => {
        if (active) {
          setStatus(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [mode, profile?.phone]);

  async function handleStartLink(sendOtpMessage: boolean) {
    if (!isValidBrPhone(phoneInput)) {
      showToast('Informe um número brasileiro válido com DDD (ex.: (31) 99557-4906).', 'error');
      return;
    }

    if (mode === 'demo') {
      const clean = normalizeBrPhoneE164(phoneInput);
      setStatus((prev) =>
        prev ? { ...prev, linked: true, verified: true, phone_e164: clean } : prev
      );
      showToast('Modo Demo: WhatsApp simulado conectado para testes visuais!');
      return;
    }

    setBusyAction(sendOtpMessage ? 'send_otp' : 'start');
    try {
      const res = await startWhatsAppLink({ phone: phoneInput, sendOtpMessage });
      setStatus(res.status);
      setPendingCode({ code: res.code, waLink: res.wa_link });
      if (sendOtpMessage && res.dispatched_via_evolution) {
        showToast('Código enviado para o seu WhatsApp via Evolution API!');
      } else if (sendOtpMessage && res.dispatch_warning) {
        showToast(
          `Código gerado (${res.code}). Clique em "Abrir WhatsApp" para enviar (${res.dispatch_warning}).`,
          'info'
        );
      } else {
        showToast(`Código ${res.code} gerado! Confirme no WhatsApp ou digite abaixo.`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao iniciar vínculo.', 'error');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVerifyOtp() {
    const clean = otpInput.replace(/\D+/g, '');
    if (clean.length !== 6) {
      showToast('Digite o código de 6 dígitos.', 'error');
      return;
    }
    setBusyAction('verify');
    try {
      const updated = await verifyWhatsAppCodeInApp(clean);
      setStatus(updated);
      setPendingCode(null);
      setOtpInput('');
      await refreshWhatsAppLinkBadge();
      showToast('Assistente FamiCash no WhatsApp ativado com sucesso!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Código inválido ou expirado.', 'error');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleUpdatePrefs(patch: Partial<WhatsAppLinkStatus>) {
    if (!status) return;
    const next = { ...status, ...patch };
    setStatus(next);

    if (mode === 'demo') {
      showToast('Preferências salvas (Modo Demo).');
      return;
    }

    setBusyAction('prefs');
    try {
      const updated = await updateWhatsAppPreferences({
        enabled: next.enabled,
        default_space_type: next.default_space_type,
        default_group_id: next.default_group_id,
        alert_due_bills: next.alert_due_bills,
        alert_thermometer: next.alert_thermometer,
        alert_group_splits: next.alert_group_splits,
        alert_weekly_summary: next.alert_weekly_summary,
      });
      setStatus(updated);
      await refreshWhatsAppLinkBadge();
      showToast('Preferências do WhatsApp salvas!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar preferências.', 'error');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSendTest() {
    if (mode === 'demo') {
      showToast('No Modo Demo o envio real via Evolution API fica desativado. Teste na conta real!', 'info');
      return;
    }
    setBusyAction('test');
    try {
      const updated = await sendWhatsAppTestMessage();
      setStatus(updated);
      showToast(`Mensagem de teste enviada para ${formatBrPhoneDisplay(updated.phone_e164)}!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Falha ao enviar teste no WhatsApp.', 'error');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleUnlink() {
    if (mode === 'demo') {
      setStatus((prev) => (prev ? { ...prev, linked: false, verified: false } : prev));
      showToast('Vínculo removido no Modo Demo.', 'info');
      return;
    }
    setBusyAction('unlink');
    try {
      const updated = await unlinkWhatsAppAssistant();
      setStatus(updated);
      setPendingCode(null);
      await refreshWhatsAppLinkBadge();
      showToast('WhatsApp desconectado do Assistente.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao desconectar.', 'error');
    } finally {
      setBusyAction(null);
    }
  }

  const isVerified = Boolean(status?.verified);

  return (
    <div className="bg-white rounded-2xl border border-emerald-200/80 p-3 shadow-xs space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <MessageCircle className="w-3.5 h-3.5" />
            </span>
            <h3 className="text-sm font-extrabold text-slate-900">Assistente no WhatsApp</h3>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-bold ${
                isVerified
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {isVerified ? 'Conectado ✓' : 'Não vinculado'}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            Envie <strong>áudio</strong>, <strong>texto</strong> ou <strong>foto da notinha/Pix</strong> no WhatsApp para lançar gastos, checar saldo e receber alertas.
          </p>
        </div>
        {!isPro && (
          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[9.5px] font-bold shrink-0">
            5 grátis/mês
          </span>
        )}
      </div>

      {loading ? (
        <div className="py-4 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
          <span>Verificando conexão...</span>
        </div>
      ) : (
        <>
          {!isVerified ? (
            <div className="space-y-2 rounded-xl bg-emerald-50/70 border border-emerald-200 p-2.5">
              <div>
                <label
                  htmlFor="wa-assistant-phone"
                  className="block text-[11px] font-bold text-emerald-950 mb-1"
                >
                  Seu número de WhatsApp (com DDD)
                </label>
                <input
                  id="wa-assistant-phone"
                  name="whatsappPhone"
                  type="tel"
                  inputMode="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(formatBrPhoneInput(e.target.value))}
                  placeholder="(31) 99557-4906"
                  className="w-full px-3 py-2 rounded-xl bg-white border border-emerald-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => handleStartLink(true)}
                  className="py-2 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center justify-center gap-1 disabled:opacity-60"
                >
                  {busyAction === 'send_otp' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>Receber Código</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => handleStartLink(false)}
                  className="py-2 px-2.5 rounded-xl bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-[11px] font-bold flex items-center justify-center gap-1 disabled:opacity-60"
                >
                  {busyAction === 'start' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>Gerar Link WhatsApp</span>
                </button>
              </div>

              {pendingCode && (
                <div className="rounded-xl bg-white border border-emerald-200 p-2.5 space-y-2">
                  <p className="text-[11px] text-slate-700">
                    Envie <strong className="font-mono text-emerald-700">VINCULAR {pendingCode.code}</strong> pelo WhatsApp cadastrado <strong>ou</strong> digite o código abaixo:
                  </p>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="wa-otp-code"
                      name="whatsappOtpCode"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value.replace(/\D+/g, '').slice(0, 6))}
                      placeholder="Código 6 dígitos"
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={handleVerifyOtp}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold shrink-0"
                    >
                      {busyAction === 'verify' ? '...' : 'Confirmar'}
                    </button>
                  </div>
                  <a
                    href={pendingCode.waLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-1.5 px-2.5 rounded-lg bg-slate-900 text-white text-[11px] font-bold flex items-center justify-center gap-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Abrir WhatsApp e Enviar VINCULAR {pendingCode.code}</span>
                  </a>
                </div>
              )}

              <p className="text-[10px] text-emerald-800 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Silêncio LGPD: o assistente responde apenas números vinculados e verificados.</span>
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-emerald-950 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>{formatBrPhoneDisplay(status?.phone_e164)}</span>
                  </p>
                  <p className="text-[10px] text-emerald-800">
                    {status?.monthly_ai_count ?? 0} lançamento(s) via IA neste mês
                    {!isPro ? ' (limite 5 grátis)' : ' • Ilimitado no seu plano'}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={handleSendTest}
                    className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-bold inline-flex items-center gap-1"
                  >
                    {busyAction === 'test' ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Send className="w-3 h-3" />
                    )}
                    <span>Testar</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={handleUnlink}
                    title="Desvincular WhatsApp"
                    className="p-1.5 rounded-lg bg-white border border-rose-200 text-rose-600 hover:bg-rose-50"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Espaço padrão ao lançar sem citar o grupo */}
              <div>
                <label
                  htmlFor="wa-default-space"
                  className="block text-[11px] font-bold text-slate-700 mb-1"
                >
                  Espaço padrão quando não citar o grupo no áudio/texto
                </label>
                <select
                  id="wa-default-space"
                  name="waDefaultSpace"
                  value={
                    status?.default_space_type === 'group' && status.default_group_id
                      ? status.default_group_id
                      : 'personal'
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'personal') {
                      void handleUpdatePrefs({
                        default_space_type: 'personal',
                        default_group_id: null,
                      });
                    } else {
                      void handleUpdatePrefs({
                        default_space_type: 'group',
                        default_group_id: val,
                      });
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="personal">Minha Conta Individual (Privada)</option>
                  {sharedGroups.map(({ group }) => (
                    <option key={group.id} value={group.id}>
                      Grupo: {group.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Alertas Proativos */}
              <div className="space-y-1.5 pt-1">
                <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <Bell className="w-3 h-3 text-amber-500" />
                  <span>Alertas no WhatsApp</span>
                </p>
                {[
                  {
                    key: 'alert_due_bills' as const,
                    label: 'Contas e parcelas vencendo (hoje e amanhã)',
                  },
                  {
                    key: 'alert_thermometer' as const,
                    label: 'Alerta imediato se o Semáforo passar de 75% / 100%',
                  },
                  {
                    key: 'alert_group_splits' as const,
                    label: 'Avisar quando lançarem rateio ou cobrança em grupo',
                  },
                  {
                    key: 'alert_weekly_summary' as const,
                    label: 'Resumo semanal automático aos domingos',
                  },
                ].map((opt) => (
                  <label
                    key={opt.key}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-100 text-[11px] text-slate-700 cursor-pointer"
                  >
                    <span>{opt.label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(status?.[opt.key])}
                      onChange={(e) => void handleUpdatePrefs({ [opt.key]: e.target.checked })}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                  </label>
                ))}
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-2 text-[10.5px] text-slate-600 flex items-start gap-1.5">
                <Mic className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  Comandos rápidos no WhatsApp: <strong>saldo</strong>, <strong>vencimentos</strong>, <strong>desfazer</strong> (até 10 min) e <strong>ajuda</strong>.
                </span>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
