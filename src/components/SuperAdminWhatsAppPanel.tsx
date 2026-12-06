import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Ban,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  Copy,
  Crown,
  Image as ImageIcon,
  Link2,
  Loader2,
  MessageSquare,
  MousePointerClick,
  Pause,
  Play,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  formatDateTimeBR,
  formatDateToBRInput,
  formatTimeToBRInput,
  maskDateBR,
  maskTimeBR,
  parseDateTimeBRToIso,
} from '../lib/format';
import {
  applyWorkerDeltasToOverview,
  isWaAutoRunnerEnabled,
  notifyWaQueueUpdated,
  setWaAutoRunnerEnabled,
  WA_AUTO_RUNNER_CHANGE_EVENT,
  WA_WORKER_TICK_EVENT,
} from '../lib/waAutoRunner';
import {
  buildUniqueWhatsAppMessage,
  FAMICASH_CREATIVES,
  HARD_MIN_WA_DELAY_SECONDS,
  MAX_WA_DELAY_SECONDS,
  MIN_WA_DELAY_SECONDS,
} from '../lib/whatsappCampaigns';
import {
  createWhatsAppCampaign,
  getEvolutionOverview,
  runEvolutionWorkerStep,
  runWhatsAppQueueAction,
  saveEvolutionSettings,
  syncEvolutionContacts,
  toggleContactOptOut,
  updateWhatsAppCampaignStatus,
  type EvolutionOverviewResponse,
  type EvolutionWorkerStepResult,
} from '../services/evolutionService';

type WaSubTab = 'contacts' | 'schedule' | 'funnel';
type ContactFilter = 'eligible' | 'blocked_month' | 'opted_out' | 'all';
type FunnelFilter = 'all' | 'queued' | 'sent' | 'clicked' | 'free' | 'paid' | 'failed';

export function SuperAdminWhatsAppPanel() {
  const { mode, showToast } = useApp();

  const [subTab, setSubTab] = useState<WaSubTab>('contacts');
  const [loading, setLoading] = useState(true);
  const [syncingContacts, setSyncingContacts] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [creatingCampaign, setCreatingCampaign] = useState(false);
  const [runningWorker, setRunningWorker] = useState(false);
  const [queueActionLoading, setQueueActionLoading] = useState<
    'pause_all' | 'resume_all' | 'stop_all' | null
  >(null);
  const [autoRunnerEnabled, setAutoRunnerEnabled] = useState(() => isWaAutoRunnerEnabled());
  const [configExpanded, setConfigExpanded] = useState(false);
  const [overview, setOverview] = useState<EvolutionOverviewResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Settings form
  const [apiUrl, setApiUrl] = useState('');
  const [globalApiKey, setGlobalApiKey] = useState('');
  const [defaultInstance, setDefaultInstance] = useState('Suporte Lynx');
  const [assistantInstance, setAssistantInstance] = useState('');
  const [assistantPhone, setAssistantPhone] = useState('');
  const [defaultDisplayName, setDefaultDisplayName] = useState('Lynx EMS Sistema');
  const [instanceToken, setInstanceToken] = useState('');
  const [minDelaySec, setMinDelaySec] = useState(MIN_WA_DELAY_SECONDS);
  const [maxDelaySec, setMaxDelaySec] = useState(MAX_WA_DELAY_SECONDS);

  // Contacts filter & selection
  const [instanceFilter, setInstanceFilter] = useState('all');
  const [contactSearch, setContactSearch] = useState('');
  const [contactFilter, setContactFilter] = useState<ContactFilter>('eligible');
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);

  // Campaign scheduler form
  const [campaignName, setCampaignName] = useState(
    () => `Convite FamiCash ${formatDateToBRInput(new Date())}`
  );
  const [sendInstance, setSendInstance] = useState('origin');
  const [selectedCreativePath, setSelectedCreativePath] = useState(FAMICASH_CREATIVES[1].path);
  const [customCreativeUrl, setCustomCreativeUrl] = useState('');
  const [scheduledDateBR, setScheduledDateBR] = useState(() =>
    formatDateToBRInput(new Date(Date.now() + 60_000))
  );
  const [scheduledTimeBR, setScheduledTimeBR] = useState(() =>
    formatTimeToBRInput(new Date(Date.now() + 60_000))
  );

  function applySchedulePreset(dt: Date) {
    setScheduledDateBR(formatDateToBRInput(dt));
    setScheduledTimeBR(formatTimeToBRInput(dt));
  }
  const [includeOptOutFooter, setIncludeOptOutFooter] = useState(true);
  const [previewSeed, setPreviewSeed] = useState(1);

  // Funnel filter
  const [funnelFilter, setFunnelFilter] = useState<FunnelFilter>('all');

  const loadData = useCallback(
    async (options?: { silent?: boolean; hydrateSettings?: boolean }) => {
      if (mode === 'demo') {
        setLoading(false);
        setLoadError(
          'Módulo WhatsApp Evolution API disponível apenas no ambiente logado na Hostinger.'
        );
        return;
      }
      if (!options?.silent) {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const data = await getEvolutionOverview();
        setOverview(data);
        if (options?.hydrateSettings !== false) {
          setApiUrl(data.settings.api_url || '');
          setDefaultInstance(data.settings.default_instance || 'Suporte Lynx');
          setAssistantInstance(data.settings.assistant_instance || '');
          setAssistantPhone(data.settings.assistant_phone || '');
          setDefaultDisplayName(data.settings.default_display_name || 'Lynx EMS Sistema');
          setMinDelaySec(
            Math.max(HARD_MIN_WA_DELAY_SECONDS, data.settings.min_delay_seconds || MIN_WA_DELAY_SECONDS)
          );
          setMaxDelaySec(
            Math.max(
              HARD_MIN_WA_DELAY_SECONDS,
              data.settings.max_delay_seconds || MAX_WA_DELAY_SECONDS
            )
          );
          if (!data.settings.api_url) {
            setConfigExpanded(true);
          }
        }
      } catch (err) {
        setLoadError(
          err instanceof Error ? err.message : 'Não foi possível carregar o módulo WhatsApp.'
        );
      } finally {
        if (!options?.silent) {
          setLoading(false);
        }
      }
    },
    [mode]
  );

  const applyWorkerResultInPlace = useCallback(
    (result: EvolutionWorkerStepResult) => {
      const hasDeltas =
        (result.updatedDispatches && result.updatedDispatches.length > 0) ||
        (result.updatedCampaigns && result.updatedCampaigns.length > 0);
      if (hasDeltas) {
        setOverview((prev) => (prev ? applyWorkerDeltasToOverview(prev, result) : prev));
        const sentContactIds = new Set(
          (result.updatedDispatches ?? [])
            .filter((d) => d.status === 'sent' && d.contact_id)
            .map((d) => d.contact_id as string)
        );
        if (sentContactIds.size > 0) {
          setSelectedContactIds((prev) => prev.filter((id) => !sentContactIds.has(id)));
        }
      } else if (result.processed > 0) {
        void loadData({ silent: true, hydrateSettings: false });
      }
    },
    [loadData]
  );

  useEffect(() => {
    void loadData({ silent: false, hydrateSettings: true });
  }, [loadData]);

  // Sync toggle state and patch ONLY changed contact/dispatch/campaign rows when worker fires
  useEffect(() => {
    const syncToggle = () => {
      setAutoRunnerEnabled(isWaAutoRunnerEnabled());
    };
    const handleWorkerTick = (event: Event) => {
      if (mode === 'demo') return;
      const detail = (event as CustomEvent<EvolutionWorkerStepResult | undefined>).detail;
      if (detail) {
        applyWorkerResultInPlace(detail);
      }
    };
    window.addEventListener(WA_AUTO_RUNNER_CHANGE_EVENT, syncToggle);
    window.addEventListener('storage', syncToggle);
    window.addEventListener(WA_WORKER_TICK_EVENT, handleWorkerTick);
    return () => {
      window.removeEventListener(WA_AUTO_RUNNER_CHANGE_EVENT, syncToggle);
      window.removeEventListener('storage', syncToggle);
      window.removeEventListener(WA_WORKER_TICK_EVENT, handleWorkerTick);
    };
  }, [mode, applyWorkerResultInPlace]);

  const contacts = useMemo(() => overview?.contacts ?? [], [overview]);
  const instances = useMemo(() => overview?.instances ?? [], [overview]);
  const campaigns = useMemo(() => overview?.campaigns ?? [], [overview]);
  const dispatches = useMemo(() => overview?.dispatches ?? [], [overview]);
  const hasActiveQueue = useMemo(
    () => campaigns.some((c) => c.status === 'scheduled' || c.status === 'running'),
    [campaigns]
  );
  const hasPausedQueue = useMemo(
    () => campaigns.some((c) => c.status === 'paused'),
    [campaigns]
  );
  const queuedDispatchesCount = useMemo(
    () => dispatches.filter((d) => d.status === 'queued' || d.status === 'sending').length,
    [dispatches]
  );

  const eligibleContacts = useMemo(
    () => contacts.filter((c) => !c.opted_out && !c.blocked_current_month),
    [contacts]
  );

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    return contacts.filter((c) => {
      if (instanceFilter !== 'all' && c.instance_name !== instanceFilter) return false;
      if (contactFilter === 'eligible' && (c.opted_out || c.blocked_current_month)) return false;
      if (contactFilter === 'blocked_month' && !c.blocked_current_month) return false;
      if (contactFilter === 'opted_out' && !c.opted_out) return false;
      if (q) {
        return (
          (c.contact_name || '').toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [contacts, instanceFilter, contactFilter, contactSearch]);

  const selectedSet = useMemo(() => new Set(selectedContactIds), [selectedContactIds]);

  const funnelStats = useMemo(() => {
    const sent = dispatches.filter((d) => d.status === 'sent').length;
    const clicked = dispatches.filter((d) => d.click_count > 0).length;
    const freeSignups = dispatches.filter(
      (d) => d.registered_user_id && d.funnel_stage === 'free'
    ).length;
    const paidSignups = dispatches.filter((d) => d.funnel_stage === 'paid').length;
    return { sent, clicked, freeSignups, paidSignups };
  }, [dispatches]);

  const filteredDispatches = useMemo(() => {
    return dispatches.filter((d) => {
      if (funnelFilter === 'all') return true;
      if (funnelFilter === 'queued') return d.status === 'queued' || d.status === 'sending';
      if (funnelFilter === 'sent') return d.status === 'sent';
      if (funnelFilter === 'clicked') return d.click_count > 0;
      if (funnelFilter === 'free') return d.funnel_stage === 'free';
      if (funnelFilter === 'paid') return d.funnel_stage === 'paid';
      if (funnelFilter === 'failed') {
        return d.status === 'failed' || d.status === 'skipped_monthly_limit';
      }
      return true;
    });
  }, [dispatches, funnelFilter]);

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await saveEvolutionSettings({
        api_url: apiUrl.trim(),
        global_api_key: globalApiKey.trim() || undefined,
        default_instance: defaultInstance.trim() || 'Suporte Lynx',
        assistant_instance: assistantInstance.trim() || undefined,
        assistant_phone: assistantPhone.trim() || undefined,
        default_display_name: defaultDisplayName.trim() || 'Lynx EMS Sistema',
        instance_token: instanceToken.trim() || undefined,
        min_delay_seconds: minDelaySec,
        max_delay_seconds: maxDelaySec,
      });
      setGlobalApiKey('');
      setInstanceToken('');
      await loadData({ silent: true, hydrateSettings: true });
      showToast('Configurações da Evolution API salvas!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar configurações.', 'error');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSyncContacts() {
    setSyncingContacts(true);
    try {
      const res = await syncEvolutionContacts();
      await loadData({ silent: true, hydrateSettings: false });
      showToast(`${res.totalSynced} contato(s) sincronizado(s) de ${res.instances.length} instância(s)!`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao sincronizar contatos da Evolution API.',
        'error'
      );
    } finally {
      setSyncingContacts(false);
    }
  }

  function toggleSelectContact(id: string, isEligible: boolean) {
    if (!isEligible) return;
    setSelectedContactIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function selectAllFilteredEligible() {
    const ids = filteredContacts
      .filter((c) => !c.opted_out && !c.blocked_current_month)
      .map((c) => c.id);
    setSelectedContactIds(Array.from(new Set([...selectedContactIds, ...ids])));
  }

  function selectAllEligibleGlobal() {
    setSelectedContactIds(eligibleContacts.map((c) => c.id));
  }

  async function handleToggleOptOut(contactId: string, nextVal: boolean) {
    try {
      await toggleContactOptOut(contactId, nextVal);
      if (nextVal) {
        setSelectedContactIds((prev) => prev.filter((id) => id !== contactId));
      }
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              contacts: prev.contacts.map((c) =>
                c.id === contactId ? { ...c, opted_out: nextVal } : c
              ),
            }
          : prev
      );
      showToast(nextVal ? 'Contato marcado como Opt-out.' : 'Opt-out removido do contato.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar opt-out.', 'error');
    }
  }

  async function handleCreateCampaign(e: FormEvent) {
    e.preventDefault();
    if (selectedContactIds.length === 0) {
      showToast('Selecione ao menos 1 contato elegível na aba Contatos.', 'error');
      setSubTab('contacts');
      return;
    }
    setCreatingCampaign(true);
    try {
      const scheduledAtIso = parseDateTimeBRToIso(scheduledDateBR, scheduledTimeBR);
      const res = await createWhatsAppCampaign({
        name: campaignName.trim() || 'Campanha FamiCash',
        sendInstance: sendInstance === 'origin' ? '' : sendInstance,
        creativePath: customCreativeUrl.trim() ? '' : selectedCreativePath,
        customCreativeUrl: customCreativeUrl.trim(),
        scheduledAt: scheduledAtIso,
        minDelaySeconds: minDelaySec,
        maxDelaySeconds: maxDelaySec,
        includeOptOutFooter,
        contactIds: selectedContactIds,
      });
      setSelectedContactIds([]);
      await loadData({ silent: true, hydrateSettings: false });
      notifyWaQueueUpdated();
      setSubTab('funnel');
      showToast(
        `Campanha criada: ${res.queuedCount} contato(s) agendado(s) (${res.skippedMonthly} bloqueado(s) pelo limite de 1/mês)!`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao programar envios.', 'error');
    } finally {
      setCreatingCampaign(false);
    }
  }

  async function handleWorkerNow() {
    setRunningWorker(true);
    try {
      const res = await runEvolutionWorkerStep();
      applyWorkerResultInPlace(res);
      if (res.outsideBusinessHours) {
        showToast('Proteção Meta: fora do horário comercial (08h às 21h BRT).', 'info');
      } else if (res.dailyLimitReached) {
        showToast('Proteção Meta: cota diária atingida hoje. Continua amanhã às 08h.', 'info');
      } else if (res.cooldownRemainingSeconds && res.cooldownRemainingSeconds > 0 && res.processed === 0) {
        showToast(
          `Proteção Meta ativa: aguarde ${res.cooldownRemainingSeconds}s para o próximo envio.`,
          'info'
        );
      } else {
        showToast(
          res.processed > 0
            ? `Processados: ${res.processed} • Enviados: ${res.sent} • Falhas: ${res.failed}`
            : 'Nenhum envio vencido para disparar neste exato segundo.',
          'info'
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao processar fila.', 'error');
    } finally {
      setRunningWorker(false);
    }
  }

  async function handleCampaignOp(campaignId: string, op: 'pause' | 'resume' | 'cancel') {
    try {
      await updateWhatsAppCampaignStatus(campaignId, op);
      setOverview((prev) => {
        if (!prev) return prev;
        const nextStatus =
          op === 'pause' ? 'paused' : op === 'resume' ? 'running' : 'canceled';
        const dispatches =
          op === 'cancel'
            ? prev.dispatches.map((d) =>
                d.campaign_id === campaignId && (d.status === 'queued' || d.status === 'sending')
                  ? { ...d, status: 'canceled' as const, funnel_stage: 'canceled' as const }
                  : d
              )
            : prev.dispatches;
        const canceledContactIds = new Set(
          op === 'cancel'
            ? prev.dispatches
                .filter(
                  (d) =>
                    d.campaign_id === campaignId &&
                    (d.status === 'queued' || d.status === 'sending') &&
                    d.contact_id
                )
                .map((d) => d.contact_id as string)
            : []
        );
        const contacts =
          canceledContactIds.size > 0
            ? prev.contacts.map((c) =>
                canceledContactIds.has(c.id) && !c.last_sent_at
                  ? { ...c, blocked_current_month: false }
                  : c
              )
            : prev.contacts;
        return {
          ...prev,
          campaigns: prev.campaigns.map((camp) =>
            camp.id === campaignId ? { ...camp, status: nextStatus } : camp
          ),
          dispatches,
          contacts,
        };
      });
      if (op === 'resume') {
        notifyWaQueueUpdated();
      }
      showToast(
        op === 'pause'
          ? 'Campanha pausada.'
          : op === 'resume'
          ? 'Campanha retomada com espaçamento seguro Meta!'
          : 'Campanha parada e contatos pendentes liberados.',
        'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar campanha.', 'error');
    }
  }

  async function handleQueueAction(op: 'pause_all' | 'resume_all' | 'stop_all') {
    if (
      op === 'stop_all' &&
      !window.confirm(
        'Parar e cancelar toda a fila pendente? Os contatos ainda não enviados serão liberados do bloqueio mensal.'
      )
    ) {
      return;
    }
    setQueueActionLoading(op);
    try {
      await runWhatsAppQueueAction(op);
      if (op === 'pause_all') {
        setWaAutoRunnerEnabled(false);
        setAutoRunnerEnabled(false);
        setOverview((prev) =>
          prev
            ? {
                ...prev,
                campaigns: prev.campaigns.map((c) =>
                  c.status === 'scheduled' || c.status === 'running'
                    ? { ...c, status: 'paused' }
                    : c
                ),
              }
            : prev
        );
        showToast('Toda a fila foi pausada.', 'info');
      } else if (op === 'resume_all') {
        setWaAutoRunnerEnabled(true);
        setAutoRunnerEnabled(true);
        setOverview((prev) =>
          prev
            ? {
                ...prev,
                campaigns: prev.campaigns.map((c) =>
                  c.status === 'paused' ? { ...c, status: 'running' } : c
                ),
              }
            : prev
        );
        notifyWaQueueUpdated();
        showToast('Fila retomada com proteção anti-ban Meta!');
      } else {
        setWaAutoRunnerEnabled(false);
        setAutoRunnerEnabled(false);
        setOverview((prev) => {
          if (!prev) return prev;
          const canceledContactIds = new Set(
            prev.dispatches
              .filter(
                (d) => (d.status === 'queued' || d.status === 'sending') && d.contact_id
              )
              .map((d) => d.contact_id as string)
          );
          return {
            ...prev,
            campaigns: prev.campaigns.map((c) =>
              c.status === 'scheduled' || c.status === 'running' || c.status === 'paused'
                ? { ...c, status: 'canceled' }
                : c
            ),
            dispatches: prev.dispatches.map((d) =>
              d.status === 'queued' || d.status === 'sending'
                ? { ...d, status: 'canceled', funnel_stage: 'canceled' }
                : d
            ),
            contacts:
              canceledContactIds.size > 0
                ? prev.contacts.map((c) =>
                    canceledContactIds.has(c.id) && !c.last_sent_at
                      ? { ...c, blocked_current_month: false }
                      : c
                  )
                : prev.contacts,
          };
        });
        showToast('Fila parada e envios pendentes cancelados.', 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao controlar a fila.', 'error');
    } finally {
      setQueueActionLoading(null);
    }
  }

  const sampleContactName =
    filteredContacts.find((c) => selectedSet.has(c.id))?.contact_name ||
    eligibleContacts[0]?.contact_name ||
    'Carlos';

  const previewMessage = buildUniqueWhatsAppMessage({
    contactName: sampleContactName,
    trackingUrl: 'https://famicash.lynxems.com.br/r/ExEmPlO123',
    variantSeed: previewSeed,
    includeOptOutFooter,
  });

  if (loading && !overview) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200 p-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
        <span>Carregando contatos Evolution API e funil WhatsApp...</span>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {loadError && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-950 leading-relaxed">
          <strong>Aviso:</strong> {loadError}
        </div>
      )}

      {/* Evolution API Connection & Sync Header */}
      <section className="bg-white rounded-3xl border border-emerald-200/80 p-4 space-y-3 shadow-xs">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <MessageSquare className="w-4 h-4 text-emerald-600 shrink-0" />
              <h2 className="text-sm font-extrabold text-slate-900 truncate">
                Evolution API • {defaultDisplayName}
              </h2>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Regra mensal ativa: <strong>máximo 1 envio por número no mesmo mês</strong> (
              {overview?.currentMonth ?? ''}) • Proteção Meta: 1,5 a 3,5 min (máx. 60/dia)
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfigExpanded((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold shrink-0"
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>{configExpanded ? 'Ocultar' : 'Configurar'}</span>
          </button>
        </div>

        {/* Instances Badges */}
        {instances.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {instances.map((inst) => (
              <span
                key={inst.name}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-900"
              >
                <Users className="w-3 h-3 text-emerald-600" />
                <span>{inst.displayName}</span>
                <span className="text-emerald-700">({inst.contactCount})</span>
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={syncingContacts}
            onClick={handleSyncContacts}
            className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingContacts ? 'animate-spin' : ''}`} />
            <span>
              {syncingContacts
                ? 'Sincronizando instâncias...'
                : 'Sincronizar Todas as Instâncias'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void loadData({ silent: true, hydrateSettings: false })}
            className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold"
          >
            Atualizar Funil
          </button>
        </div>

        {configExpanded && (
          <form
            onSubmit={handleSaveSettings}
            className="border-t border-slate-100 pt-3 space-y-2.5 text-xs"
          >
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-1">
                URL Base da Evolution API *
              </label>
              <input
                type="url"
                value={apiUrl}
                onChange={(e) => setApiUrl(e.target.value)}
                placeholder="https://evolution.seudominio.com.br"
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  Nome Técnico na Evolution
                </label>
                <input
                  type="text"
                  value={defaultInstance}
                  onChange={(e) => setDefaultInstance(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  Nome Exibido no Painel
                </label>
                <input
                  type="text"
                  value={defaultDisplayName}
                  onChange={(e) => setDefaultDisplayName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  Global API Key{' '}
                  {overview?.settings.has_global_api_key ? '(Salva • opcional)' : '(para listar todas)'}
                </label>
                <input
                  type="password"
                  value={globalApiKey}
                  onChange={(e) => setGlobalApiKey(e.target.value)}
                  placeholder="Opcional para listar múltiplas instâncias"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  Token da Instância{' '}
                  {overview?.settings.has_instance_token ? '(Salvo no servidor)' : ''}
                </label>
                <input
                  type="password"
                  value={instanceToken}
                  onChange={(e) => setInstanceToken(e.target.value)}
                  placeholder="Manter atual ou colar novo token"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  Instância Assistente IA (opcional — padrão: {defaultInstance})
                </label>
                <input
                  type="text"
                  value={assistantInstance}
                  onChange={(e) => setAssistantInstance(e.target.value)}
                  placeholder="Deixe vazio para usar a instância principal"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  Número WhatsApp do Bot (para links wa.me)
                </label>
                <input
                  type="text"
                  value={assistantPhone}
                  onChange={(e) => setAssistantPhone(e.target.value)}
                  placeholder="Ex.: 5531999990000"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            </div>

            {overview?.settings.cron_url_hint && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold text-slate-500">
                    Cron Hostinger (rodar fila em segundo plano a cada 1 min):
                  </p>
                  <p className="text-[10px] font-mono text-slate-700 truncate">
                    {overview.settings.cron_url_hint}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(overview.settings.cron_url_hint || '');
                    showToast('URL do Cron copiada!');
                  }}
                  className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {overview?.settings.alerts_cron_url_hint && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold text-emerald-900">
                    Cron Alertas Assistente ({overview.verified_assistant_users ?? 0} usuário(s) conectado(s)):
                  </p>
                  <p className="text-[10px] font-mono text-emerald-800 truncate">
                    {overview.settings.alerts_cron_url_hint}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(overview.settings.alerts_cron_url_hint || '');
                    showToast('URL do Cron de Alertas copiada!');
                  }}
                  className="p-1.5 rounded-lg bg-white border border-emerald-200 text-emerald-700 shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={savingSettings}
              className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold"
            >
              {savingSettings ? 'Salvando...' : 'Salvar Configuração Evolution'}
            </button>
          </form>
        )}
      </section>

      {/* Funnel KPIs */}
      <div className="grid grid-cols-5 gap-1.5">
        <div className="bg-white border border-slate-200/80 rounded-2xl p-2 text-center">
          <p className="text-[9px] font-bold text-slate-500 uppercase">Contatos</p>
          <p className="text-sm font-extrabold text-slate-900 tabular-nums">{contacts.length}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-2xl p-2 text-center">
          <p className="text-[9px] font-bold text-sky-700 uppercase">Enviados</p>
          <p className="text-sm font-extrabold text-sky-700 tabular-nums">{funnelStats.sent}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-2xl p-2 text-center">
          <p className="text-[9px] font-bold text-violet-700 uppercase">Clicaram</p>
          <p className="text-sm font-extrabold text-violet-700 tabular-nums">
            {funnelStats.clicked}
          </p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-2xl p-2 text-center">
          <p className="text-[9px] font-bold text-emerald-700 uppercase">Grátis</p>
          <p className="text-sm font-extrabold text-emerald-700 tabular-nums">
            {funnelStats.freeSignups}
          </p>
        </div>
        <div className="bg-white border border-amber-300 bg-amber-50/70 rounded-2xl p-2 text-center">
          <p className="text-[9px] font-bold text-amber-800 uppercase">Pagos</p>
          <p className="text-sm font-extrabold text-amber-900 tabular-nums">
            {funnelStats.paidSignups}
          </p>
        </div>
      </div>

      {/* Internal Sub-Tabs */}
      <div className="grid grid-cols-3 bg-white border border-slate-200/80 p-1 rounded-2xl text-xs font-bold shadow-xs">
        <button
          type="button"
          onClick={() => setSubTab('contacts')}
          className={`py-2 px-1 rounded-xl flex items-center justify-center gap-1 transition-all ${
            subTab === 'contacts' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Contatos ({contacts.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('schedule')}
          className={`py-2 px-1 rounded-xl flex items-center justify-center gap-1 transition-all ${
            subTab === 'schedule' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600'
          }`}
        >
          <CalendarClock className="w-3.5 h-3.5" />
          <span>Programar ({selectedContactIds.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('funnel')}
          className={`py-2 px-1 rounded-xl flex items-center justify-center gap-1 transition-all ${
            subTab === 'funnel' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600'
          }`}
        >
          <MousePointerClick className="w-3.5 h-3.5" />
          <span>Funil ({dispatches.length})</span>
        </button>
      </div>

      {/* SUB-TAB 1: CONTACTS */}
      {subTab === 'contacts' && (
        <section className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              value={instanceFilter}
              onChange={(e) => setInstanceFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold"
            >
              <option value="all">Todas as instâncias ({contacts.length})</option>
              {instances.map((inst) => (
                <option key={inst.name} value={inst.name}>
                  {inst.displayName} ({inst.contactCount})
                </option>
              ))}
            </select>

            <input
              type="search"
              value={contactSearch}
              onChange={(e) => setContactSearch(e.target.value)}
              placeholder="Buscar nome ou telefone..."
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['eligible', `Elegíveis mês (${eligibleContacts.length})`],
                ['blocked_month', 'Já enviados este mês'],
                ['opted_out', 'Opt-out'],
                ['all', 'Todos'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setContactFilter(key)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors ${
                  contactFilter === key
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Bulk Select Actions */}
          <div className="bg-white border border-slate-200/80 rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={selectAllFilteredEligible}
                className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold inline-flex items-center gap-1"
              >
                <CheckSquare className="w-3 h-3" />
                <span>Selecionar filtrados</span>
              </button>
              <button
                type="button"
                onClick={selectAllEligibleGlobal}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold"
              >
                Todos elegíveis
              </button>
              {selectedContactIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedContactIds([])}
                  className="px-2 py-1 rounded-lg text-rose-600 hover:bg-rose-50 font-bold"
                >
                  Limpar ({selectedContactIds.length})
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSubTab('schedule')}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold inline-flex items-center gap-1"
            >
              <Send className="w-3 h-3" />
              <span>Programar ({selectedContactIds.length})</span>
            </button>
          </div>

          <div className="space-y-1.5 max-h-96 overflow-y-auto pr-0.5">
            {filteredContacts.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                Nenhum contato carregado neste filtro. Configure a URL da Evolution API e clique em{' '}
                <strong>Sincronizar Todas as Instâncias</strong>.
              </div>
            ) : (
              filteredContacts.map((c) => {
                const isEligible = !c.opted_out && !c.blocked_current_month;
                const checked = selectedSet.has(c.id);
                return (
                  <div
                    key={c.id}
                    className={`bg-white border rounded-2xl p-3 flex items-center justify-between gap-2 text-xs ${
                      checked ? 'border-emerald-500 bg-emerald-50/40' : 'border-slate-200/80'
                    }`}
                  >
                    <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!isEligible}
                        checked={checked}
                        onChange={() => toggleSelectContact(c.id, isEligible)}
                        className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 shrink-0 disabled:opacity-40"
                      />
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">
                          {c.contact_name || `+${c.phone}`}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          +{c.phone} • {c.instance_display_name}
                        </p>
                      </div>
                    </label>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {c.opted_out ? (
                        <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold">
                          Opt-out
                        </span>
                      ) : c.blocked_current_month ? (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold">
                          Enviado no mês
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                          Elegível
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => handleToggleOptOut(c.id, !c.opted_out)}
                        title={c.opted_out ? 'Reabilitar contato' : 'Bloquear envios (Opt-out)'}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-600"
                      >
                        <Ban className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* SUB-TAB 2: SCHEDULE CAMPAIGN */}
      {subTab === 'schedule' && (
        <form onSubmit={handleCreateCampaign} className="space-y-3.5">
          <div className="bg-white rounded-3xl border border-slate-200/80 p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <p className="font-extrabold text-slate-900">
                Público alvo: {selectedContactIds.length} contato(s) selecionado(s)
              </p>
              <button
                type="button"
                onClick={selectAllEligibleGlobal}
                className="text-[11px] font-bold text-emerald-700 hover:underline"
              >
                Usar todos elegíveis ({eligibleContacts.length})
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  Nome da Campanha
                </label>
                <input
                  type="text"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  Instância de Envio
                </label>
                <select
                  value={sendInstance}
                  onChange={(e) => setSendInstance(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                >
                  <option value="origin">Instância de origem de cada contato</option>
                  {instances.map((inst) => (
                    <option key={inst.name} value={inst.name}>
                      Forçar: {inst.displayName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[10px] font-bold text-slate-500">
                  Início programado (padrão Brasil)
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => applySchedulePreset(new Date(Date.now() + 60_000))}
                    className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-emerald-100 text-[10px] font-bold text-slate-700"
                  >
                    Agora
                  </button>
                  <button
                    type="button"
                    onClick={() => applySchedulePreset(new Date(Date.now() + 10 * 60_000))}
                    className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-emerald-100 text-[10px] font-bold text-slate-700"
                  >
                    +10 min
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const tomorrow = new Date();
                      tomorrow.setDate(tomorrow.getDate() + 1);
                      tomorrow.setHours(9, 0, 0, 0);
                      applySchedulePreset(tomorrow);
                    }}
                    className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-emerald-100 text-[10px] font-bold text-slate-700"
                  >
                    Amanhã 09:00
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">
                    Data (DD/MM/AAAA)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="DD/MM/AAAA"
                    value={scheduledDateBR}
                    onChange={(e) => setScheduledDateBR(maskDateBR(e.target.value))}
                    required
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">
                    Hora (HH:MM • 24h)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={5}
                    placeholder="HH:MM"
                    value={scheduledTimeBR}
                    onChange={(e) => setScheduledTimeBR(maskTimeBR(e.target.value))}
                    required
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs tabular-nums"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  Mín. (seg) • Meta ≥ 1,5m
                </label>
                <input
                  type="number"
                  min={HARD_MIN_WA_DELAY_SECONDS}
                  max={600}
                  value={minDelaySec}
                  onChange={(e) =>
                    setMinDelaySec(
                      Math.max(HARD_MIN_WA_DELAY_SECONDS, Number(e.target.value) || MIN_WA_DELAY_SECONDS)
                    )
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  Máx. (seg) • Meta 3,5m
                </label>
                <input
                  type="number"
                  min={minDelaySec}
                  max={900}
                  value={maxDelaySec}
                  onChange={(e) =>
                    setMaxDelaySec(Math.max(minDelaySec, Number(e.target.value) || MAX_WA_DELAY_SECONDS))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-2.5 flex items-start gap-2 text-[11px] text-emerald-950">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <span>
                <strong>Proteção Meta anti-bloqueio ativa:</strong> 1 envio por vez (1,5–3,5 min),
                pausa extra de 8–15 min a cada 10 mensagens, limite de 60/dia e janela das 08h às 21h BRT.
              </span>
            </div>
          </div>

          {/* Creative Gallery */}
          <div className="bg-white rounded-3xl border border-slate-200/80 p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-emerald-600" />
                <span className="font-extrabold text-slate-900">Criativo do FamiCash</span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCreativePath('')}
                className="text-[11px] font-semibold text-slate-500 hover:underline"
              >
                Enviar só texto
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {FAMICASH_CREATIVES.map((cr) => {
                const active = !customCreativeUrl && selectedCreativePath === cr.path;
                return (
                  <button
                    key={cr.id}
                    type="button"
                    onClick={() => {
                      setCustomCreativeUrl('');
                      setSelectedCreativePath(cr.path);
                    }}
                    className={`rounded-2xl border-2 overflow-hidden text-left transition-all ${
                      active ? 'border-emerald-600 ring-2 ring-emerald-200' : 'border-slate-200'
                    }`}
                  >
                    <img
                      src={cr.path}
                      alt={cr.title}
                      className="w-full h-20 object-cover bg-slate-100"
                    />
                    <div className="p-1.5">
                      <p className="text-[10px] font-bold text-slate-900 truncate">{cr.title}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            <input
              type="url"
              value={customCreativeUrl}
              onChange={(e) => setCustomCreativeUrl(e.target.value)}
              placeholder="Ou cole a URL pública de uma outra imagem HTTPS (opcional)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
          </div>

          {/* Live Unique Message Preview */}
          <div className="bg-white rounded-3xl border border-slate-200/80 p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-500" />
                <span className="font-extrabold text-slate-900">
                  Prévia de Mensagem Única (varia em cada envio)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewSeed((s) => s + 1)}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold"
              >
                Sortear outro texto
              </button>
            </div>

            <pre className="whitespace-pre-wrap font-sans bg-emerald-50/70 border border-emerald-200 rounded-2xl p-3 text-xs text-slate-800 leading-relaxed">
              {previewMessage}
            </pre>

            <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeOptOutFooter}
                onChange={(e) => setIncludeOptOutFooter(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Incluir opção discreta de descadastro LGPD (&quot;responda PARAR&quot;)</span>
            </label>

            <button
              type="submit"
              disabled={creatingCampaign}
              className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm"
            >
              <Send className="w-4 h-4" />
              <span>
                {creatingCampaign
                  ? 'Programando fila...'
                  : `Programar Envios (${selectedContactIds.length} selecionado(s))`}
              </span>
            </button>
          </div>
        </form>
      )}

      {/* SUB-TAB 3: QUEUE & CONVERSION FUNNEL */}
      {subTab === 'funnel' && (
        <section className="space-y-3">
          {/* Worker Runner & Queue Controls */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-3 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {hasActiveQueue && (
                <button
                  type="button"
                  disabled={queueActionLoading !== null}
                  onClick={() => void handleQueueAction('pause_all')}
                  className="px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 disabled:opacity-50 text-amber-950 font-bold inline-flex items-center gap-1"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>{queueActionLoading === 'pause_all' ? 'Pausando...' : 'Pausar Fila'}</span>
                </button>
              )}

              {hasPausedQueue && (
                <button
                  type="button"
                  disabled={queueActionLoading !== null}
                  onClick={() => void handleQueueAction('resume_all')}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{queueActionLoading === 'resume_all' ? 'Retomando...' : 'Retomar Fila'}</span>
                </button>
              )}

              {(hasActiveQueue || hasPausedQueue || queuedDispatchesCount > 0) && (
                <button
                  type="button"
                  disabled={queueActionLoading !== null}
                  onClick={() => void handleQueueAction('stop_all')}
                  className="px-3 py-1.5 rounded-xl bg-rose-100 hover:bg-rose-200 disabled:opacity-50 text-rose-900 font-bold inline-flex items-center gap-1"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>{queueActionLoading === 'stop_all' ? 'Parando...' : 'Parar Fila'}</span>
                </button>
              )}

              <button
                type="button"
                disabled={runningWorker}
                onClick={handleWorkerNow}
                className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{runningWorker ? 'Processando...' : 'Processar 1 Envio'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !autoRunnerEnabled;
                  setWaAutoRunnerEnabled(next);
                  setAutoRunnerEnabled(next);
                  showToast(
                    next
                      ? 'Auto-envio em segundo plano ativado!'
                      : 'Auto-envio em segundo plano pausado.',
                    'info'
                  );
                }}
                className={`px-3 py-1.5 rounded-xl font-bold inline-flex items-center gap-1 border ${
                  autoRunnerEnabled
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}
              >
                {autoRunnerEnabled ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    <span>Auto-envio Global Ativo</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    <span>Ativar Auto-envio Global</span>
                  </>
                )}
              </button>
            </div>
            <p className="text-[10px] text-slate-500 leading-relaxed">
              Proteção Meta ativa: <strong>1,5–3,5 min</strong> entre envios • Pausa <strong>8–15 min</strong> a cada 10 msgs • Máx. <strong>60/dia</strong> • Janela <strong>08h–21h BRT</strong>.{' '}
              {autoRunnerEnabled
                ? 'Atualiza contato a contato ao vivo sem recarregar a página.'
                : 'Auto-envio do navegador pausado.'}
            </p>
          </div>

          {/* Campaigns List */}
          {campaigns.length > 0 && (
            <div className="space-y-2">
              {campaigns.slice(0, 6).map((camp) => (
                <div
                  key={camp.id}
                  className="bg-white border border-slate-200/80 rounded-2xl p-3 text-xs flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">{camp.name}</p>
                    <p className="text-[11px] text-slate-500">
                      Status: <strong>{camp.status}</strong> • Enviados:{' '}
                      <strong>
                        {camp.sent_count}/{camp.total_targets}
                      </strong>
                      {camp.failed_count > 0 ? ` • Falhas: ${camp.failed_count}` : ''}
                    </p>
                  </div>
                  {(camp.status === 'scheduled' || camp.status === 'running' || camp.status === 'paused') && (
                    <div className="flex items-center gap-1 shrink-0">
                      {camp.status === 'paused' ? (
                        <button
                          type="button"
                          onClick={() => handleCampaignOp(camp.id, 'resume')}
                          className="p-1.5 rounded-lg bg-emerald-100 text-emerald-800"
                          title="Retomar"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleCampaignOp(camp.id, 'pause')}
                          className="p-1.5 rounded-lg bg-amber-100 text-amber-800"
                          title="Pausar"
                        >
                          <Pause className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCampaignOp(camp.id, 'cancel')}
                        className="p-1.5 rounded-lg bg-rose-100 text-rose-700"
                        title="Cancelar"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Funnel Filters */}
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'Todos'],
                ['queued', 'Na Fila'],
                ['sent', 'Enviados'],
                ['clicked', 'Clicou Link'],
                ['free', 'Cadastro Grátis'],
                ['paid', 'Assinou Pago'],
                ['failed', 'Erros'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFunnelFilter(key)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors ${
                  funnelFilter === key
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Dispatches / Leads Table */}
          <div className="space-y-1.5 max-h-96 overflow-y-auto pr-0.5">
            {filteredDispatches.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                Nenhum disparo encontrado neste filtro.
              </div>
            ) : (
              filteredDispatches.map((d) => (
                <div
                  key={d.id}
                  className="bg-white border border-slate-200/80 rounded-2xl p-3 text-xs space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">
                        {d.contact_name || `+${d.phone}`}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        +{d.phone} • {d.instance_display_name} • Mês {d.sent_month}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {d.funnel_stage === 'paid' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                          <Crown className="w-3 h-3" />
                          <span>Assinou Pago</span>
                        </span>
                      )}
                      {d.funnel_stage === 'free' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                          <UserPlus className="w-3 h-3" />
                          <span>Cadastro Grátis</span>
                        </span>
                      )}
                      {d.funnel_stage === 'clicked' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 text-[10px] font-extrabold">
                          <Link2 className="w-3 h-3" />
                          <span>Clicou ({d.click_count}x)</span>
                        </span>
                      )}
                      {d.funnel_stage === 'sent' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[10px] font-bold">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Enviado</span>
                        </span>
                      )}
                      {(d.status === 'queued' || d.status === 'sending') && (
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold">
                          Agendado
                        </span>
                      )}
                      {d.status === 'failed' && (
                        <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
                          Falhou
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                    <span>
                      {d.sent_at
                        ? `Enviado ${formatDateTimeBR(d.sent_at)}`
                        : `Previsto ${formatDateTimeBR(d.scheduled_for)}`}
                      {d.first_clicked_at ? ` • 1º clique ${formatDateTimeBR(d.first_clicked_at)}` : ''}
                    </span>
                    {d.registered_user && (
                      <span className="font-bold text-slate-700">
                        {d.registered_user.full_name} ({d.registered_user.email})
                      </span>
                    )}
                  </div>

                  {d.error_message && (
                    <p className="text-[10px] text-rose-600">{d.error_message}</p>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
}
