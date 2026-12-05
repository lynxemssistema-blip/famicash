import { useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Crown,
  History,
  Landmark,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  formatCurrency,
  formatDateBR,
  formatDateToBRInput,
  isoToDateBRInput,
  maskDateBR,
  parseDateBRToEndIso,
} from '../lib/format';
import { getGroupPlanTierLabel, getGroupTierDefaultMaxMembers } from '../lib/plans';
import { syncAsaasReceivedPayments, type AsaasSyncResult } from '../services/asaasService';
import type { GroupPlanTier, PlanStatus, PlanTier } from '../types/database';
import { AuditHistorySection } from './AuditHistorySection';
import { SuperAdminWhatsAppPanel } from './SuperAdminWhatsAppPanel';

type AdminSectionTab = 'users' | 'groups' | 'whatsapp' | 'asaas' | 'audit';
type UserFilter = 'all' | 'pro' | 'free' | 'attention';

const ADMIN_PERIOD_PRESETS = [
  { label: '+30d', days: 30 },
  { label: '+90d', days: 90 },
  { label: '+6m', days: 180 },
  { label: '+1 ano', days: 365 },
  { label: '+2 anos', days: 730 },
] as const;

function addDaysToDateInput(days: number): string {
  return formatDateToBRInput(new Date(Date.now() + days * 24 * 60 * 60 * 1000));
}

export function SuperAdminView() {
  const {
    mode,
    workspace,
    allProfiles,
    sharedGroups,
    setActiveTab,
    setWorkspaceToGroup,
    refreshSuperAdminData,
    refreshWorkspaceData,
    updateUserAccessBySuperAdmin,
    updateGroupAccessBySuperAdmin,
    showToast,
  } = useApp();

  const [section, setSection] = useState<AdminSectionTab>('users');
  const [refreshingAll, setRefreshingAll] = useState(false);

  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<UserFilter>('all');
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [userDraftTier, setUserDraftTier] = useState<PlanTier>('free');
  const [userDraftStatus, setUserDraftStatus] = useState<PlanStatus>('active');
  const [userDraftExpires, setUserDraftExpires] = useState('');
  const [savingUserAccessId, setSavingUserAccessId] = useState<string | null>(null);

  const [groupSearch, setGroupSearch] = useState('');
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupDraftTier, setGroupDraftTier] = useState<GroupPlanTier>('free');
  const [groupDraftStatus, setGroupDraftStatus] = useState<PlanStatus>('active');
  const [groupDraftMaxMembers, setGroupDraftMaxMembers] = useState<number>(2);
  const [groupDraftExpires, setGroupDraftExpires] = useState('');
  const [savingGroupAccessId, setSavingGroupAccessId] = useState<string | null>(null);

  const [syncingAsaas, setSyncingAsaas] = useState(false);
  const [onlyFamicashGroupSync, setOnlyFamicashGroupSync] = useState(true);
  const [lastAsaasSync, setLastAsaasSync] = useState<AsaasSyncResult | null>(null);

  const proUsersCount = allProfiles.filter((p) => p.plan_tier === 'pro').length;
  const paidGroupsCount = sharedGroups.filter(
    ({ group }) => group.plan_tier && group.plan_tier !== 'free'
  ).length;

  async function handleRefreshAll() {
    setRefreshingAll(true);
    try {
      await refreshSuperAdminData();
      showToast('Dados de usuários, grupos e auditoria atualizados!', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar painel.', 'error');
    } finally {
      setRefreshingAll(false);
    }
  }

  function openUserAccessEditor(targetProfile: (typeof allProfiles)[number]) {
    if (editingUserId === targetProfile.id) {
      setEditingUserId(null);
      return;
    }
    setEditingUserId(targetProfile.id);
    setUserDraftTier(targetProfile.plan_tier ?? 'free');
    setUserDraftStatus(targetProfile.plan_status ?? 'active');
    setUserDraftExpires(isoToDateBRInput(targetProfile.plan_expires_at));
  }

  async function handleSaveUserAccess(targetUserId: string) {
    setSavingUserAccessId(targetUserId);
    try {
      await updateUserAccessBySuperAdmin(targetUserId, {
        plan_tier: userDraftTier,
        plan_status: userDraftStatus,
        plan_expires_at: parseDateBRToEndIso(userDraftExpires),
      });
      setEditingUserId(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar acesso do usuário.', 'error');
    } finally {
      setSavingUserAccessId(null);
    }
  }

  function openGroupAccessEditor(targetGroup: (typeof sharedGroups)[number]['group']) {
    if (editingGroupId === targetGroup.id) {
      setEditingGroupId(null);
      return;
    }
    setEditingGroupId(targetGroup.id);
    const tier = targetGroup.plan_tier ?? 'free';
    setGroupDraftTier(tier);
    setGroupDraftStatus(targetGroup.plan_status ?? 'active');
    setGroupDraftMaxMembers(targetGroup.max_members ?? getGroupTierDefaultMaxMembers(tier));
    setGroupDraftExpires(isoToDateBRInput(targetGroup.plan_expires_at));
  }

  async function handleSaveGroupAccess(groupId: string) {
    setSavingGroupAccessId(groupId);
    try {
      await updateGroupAccessBySuperAdmin(groupId, {
        plan_tier: groupDraftTier,
        plan_status: groupDraftStatus,
        max_members: Math.max(1, Number(groupDraftMaxMembers) || 2),
        plan_expires_at: parseDateBRToEndIso(groupDraftExpires),
      });
      setEditingGroupId(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar pacote do grupo.', 'error');
    } finally {
      setSavingGroupAccessId(null);
    }
  }

  async function handleSyncAsaas() {
    if (mode === 'demo') {
      showToast('Sincronização real com Asaas disponível no ambiente logado.', 'info');
      return;
    }
    setSyncingAsaas(true);
    try {
      const targetGroupId = workspace.type === 'group' ? workspace.group.id : null;
      const res = await syncAsaasReceivedPayments({
        onlyFamicashGroup: onlyFamicashGroupSync,
        targetGroupId,
      });
      setLastAsaasSync(res);
      await refreshWorkspaceData();
      showToast(
        res.importedCount > 0
          ? `${res.importedCount} recebimento(s) importado(s) do Asaas (${formatCurrency(
              res.totalImportedAmount
            )})!`
          : 'Tudo em dia! Nenhum recebimento novo para importar.'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao sincronizar recebimentos do Asaas.',
        'error'
      );
    } finally {
      setSyncingAsaas(false);
    }
  }

  const filteredProfiles = allProfiles.filter((p) => {
    if (userFilter === 'pro' && p.plan_tier !== 'pro') return false;
    if (userFilter === 'free' && p.plan_tier === 'pro') return false;
    if (userFilter === 'attention' && p.plan_status !== 'past_due' && p.plan_status !== 'pending') {
      return false;
    }
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (p.full_name || '').toLowerCase().includes(q) ||
      (p.email || '').toLowerCase().includes(q)
    );
  });

  const filteredGroups = sharedGroups.filter(({ group }) => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      group.name.toLowerCase().includes(q) ||
      group.invite_code.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      {/* Dedicated Super Admin Hero */}
      <section className="rounded-3xl bg-gradient-to-br from-amber-950 via-slate-900 to-slate-950 text-white p-5 shadow-lg space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
              <Crown className="w-3.5 h-3.5" />
              <span>Administração Global</span>
            </span>
            <h1 className="text-lg font-extrabold font-display mt-0.5">
              Painel Super Admin
            </h1>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={refreshingAll}
              onClick={handleRefreshAll}
              title="Atualizar dados"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingAll ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('home')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Início</span>
            </button>
          </div>
        </div>

        <p className="text-xs text-amber-100/80 leading-relaxed">
          Gerencie todos os usuários e grupos em um único lugar: libere acesso grátis/Pro por
          períodos longos, altere pacotes de vagas e sincronize receitas Asaas.
        </p>

        {/* Compact KPI Tiles */}
        <div className="grid grid-cols-4 gap-2 pt-1">
          <div className="rounded-2xl bg-white/10 border border-white/10 p-2.5 text-center">
            <p className="text-[10px] font-semibold text-amber-200/80">Usuários</p>
            <p className="text-base font-extrabold tabular-nums mt-0.5">{allProfiles.length}</p>
          </div>
          <div className="rounded-2xl bg-white/10 border border-white/10 p-2.5 text-center">
            <p className="text-[10px] font-semibold text-emerald-300">Pro</p>
            <p className="text-base font-extrabold tabular-nums mt-0.5">{proUsersCount}</p>
          </div>
          <div className="rounded-2xl bg-white/10 border border-white/10 p-2.5 text-center">
            <p className="text-[10px] font-semibold text-sky-200">Grupos</p>
            <p className="text-base font-extrabold tabular-nums mt-0.5">{sharedGroups.length}</p>
          </div>
          <div className="rounded-2xl bg-white/10 border border-white/10 p-2.5 text-center">
            <p className="text-[10px] font-semibold text-amber-300">Pagos</p>
            <p className="text-base font-extrabold tabular-nums mt-0.5">{paidGroupsCount}</p>
          </div>
        </div>
      </section>

      {/* Section Switcher */}
      <div className="grid grid-cols-5 bg-white border border-slate-200/80 p-1 rounded-2xl text-[10px] font-bold shadow-xs">
        <button
          type="button"
          onClick={() => setSection('users')}
          className={`py-2 px-1 rounded-xl flex items-center justify-center gap-1 transition-all ${
            section === 'users'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          <span>Usuários</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('groups')}
          className={`py-2 px-1 rounded-xl flex items-center justify-center gap-1 transition-all ${
            section === 'groups'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Users className="w-3.5 h-3.5 shrink-0" />
          <span>Grupos</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('whatsapp')}
          className={`py-2 px-1 rounded-xl flex items-center justify-center gap-1 transition-all ${
            section === 'whatsapp'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'text-emerald-700 hover:text-emerald-900'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5 shrink-0" />
          <span>WhatsApp</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('asaas')}
          className={`py-2 px-1 rounded-xl flex items-center justify-center gap-1 transition-all ${
            section === 'asaas'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Landmark className="w-3.5 h-3.5 shrink-0" />
          <span>Asaas</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('audit')}
          className={`py-2 px-1 rounded-xl flex items-center justify-center gap-1 transition-all ${
            section === 'audit'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <History className="w-3.5 h-3.5 shrink-0" />
          <span>Auditoria</span>
        </button>
      </div>

      {/* USERS MANAGEMENT */}
      {section === 'users' && (
        <section className="space-y-3">
          <input
            type="search"
            value={userSearch}
            onChange={(e) => setUserSearch(e.target.value)}
            placeholder="Buscar usuário por nome ou e-mail..."
            className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-400"
          />

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', `Todos (${allProfiles.length})`],
                ['pro', `Pro (${proUsersCount})`],
                ['free', `Grátis (${allProfiles.length - proUsersCount})`],
                ['attention', 'Atenção'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setUserFilter(key)}
                className={`px-3 py-1 rounded-full text-[11px] font-bold transition-colors ${
                  userFilter === key
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            {filteredProfiles.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                Nenhum usuário encontrado para esse filtro.
              </div>
            ) : (
              filteredProfiles.map((p) => {
                const isEditing = editingUserId === p.id;
                return (
                  <div
                    key={p.id}
                    className="bg-white border border-slate-200/80 rounded-2xl p-3.5 text-xs space-y-2.5 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="font-bold text-slate-900 truncate">
                            {p.full_name || p.email}
                          </p>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                              p.is_super_admin
                                ? 'bg-amber-100 text-amber-800'
                                : p.plan_tier === 'pro'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {p.is_super_admin
                              ? 'Super Admin'
                              : p.plan_tier === 'pro'
                              ? 'Pro'
                              : 'Grátis'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 truncate">{p.email}</p>
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          Status: <strong>{p.plan_status ?? 'active'}</strong>
                          {p.plan_expires_at
                            ? ` • Até ${formatDateBR(p.plan_expires_at)}`
                            : ' • Sem vencimento'}
                        </p>
                      </div>

                      {!p.is_super_admin && (
                        <button
                          type="button"
                          onClick={() => openUserAccessEditor(p)}
                          className="px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 text-[11px] font-bold shrink-0"
                        >
                          {isEditing ? 'Fechar' : 'Gerenciar acesso'}
                        </button>
                      )}
                    </div>

                    {isEditing && !p.is_super_admin && (
                      <div className="border-t border-slate-100 pt-2.5 space-y-2.5">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-1">
                              Plano
                            </label>
                            <select
                              value={userDraftTier}
                              onChange={(e) => setUserDraftTier(e.target.value as PlanTier)}
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold"
                            >
                              <option value="free">Grátis</option>
                              <option value="pro">Pro (Cortesia / Pago)</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-1">
                              Status
                            </label>
                            <select
                              value={userDraftStatus}
                              onChange={(e) => setUserDraftStatus(e.target.value as PlanStatus)}
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold"
                            >
                              <option value="active">Ativo</option>
                              <option value="pending">Pendente</option>
                              <option value="past_due">Em atraso</option>
                              <option value="canceled">Cancelado</option>
                            </select>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-[10px] font-bold text-slate-500">
                              Validade / Período grátis ou Pro
                            </label>
                            <button
                              type="button"
                              onClick={() => setUserDraftExpires('')}
                              className="text-[10px] font-bold text-emerald-700 hover:underline"
                            >
                              Sem vencimento (Vitalício)
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {ADMIN_PERIOD_PRESETS.map((preset) => (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => setUserDraftExpires(addDaysToDateInput(preset.days))}
                                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-emerald-100 text-[10px] font-bold text-slate-700"
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={10}
                            placeholder="DD/MM/AAAA (vazio = vitalício)"
                            value={userDraftExpires}
                            onChange={(e) => setUserDraftExpires(maskDateBR(e.target.value))}
                            className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs tabular-nums"
                          />
                        </div>

                        <button
                          type="button"
                          disabled={savingUserAccessId === p.id}
                          onClick={() => handleSaveUserAccess(p.id)}
                          className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold"
                        >
                          {savingUserAccessId === p.id
                            ? 'Salvando...'
                            : 'Salvar acesso do usuário'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* GROUPS MANAGEMENT */}
      {section === 'groups' && (
        <section className="space-y-3">
          <input
            type="search"
            value={groupSearch}
            onChange={(e) => setGroupSearch(e.target.value)}
            placeholder="Buscar grupo por nome ou código FAM-..."
            className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-400"
          />

          <div className="space-y-2">
            {filteredGroups.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                Nenhum grupo encontrado.
              </div>
            ) : (
              filteredGroups.map(({ group }) => {
                const isEditing = editingGroupId === group.id;
                return (
                  <div
                    key={group.id}
                    className="bg-white border border-slate-200/80 rounded-2xl p-3.5 text-xs space-y-2.5 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">{group.name}</p>
                        <p className="text-[11px] text-slate-600">
                          {getGroupPlanTierLabel(group.plan_tier)} • Até {group.max_members ?? 2}{' '}
                          pessoas • Cód. <span className="font-mono">{group.invite_code}</span>
                        </p>
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          Status: <strong>{group.plan_status ?? 'active'}</strong>
                          {group.plan_expires_at
                            ? ` • Até ${formatDateBR(group.plan_expires_at)}`
                            : ' • Sem vencimento'}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setWorkspaceToGroup(group.id);
                            setActiveTab('home');
                          }}
                          title="Abrir este grupo"
                          className="inline-flex items-center gap-0.5 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold"
                        >
                          <span>Abrir</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openGroupAccessEditor(group)}
                          className="px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 text-[11px] font-bold"
                        >
                          {isEditing ? 'Fechar' : 'Pacote'}
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="border-t border-slate-100 pt-2.5 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-1">
                              Pacote do grupo
                            </label>
                            <select
                              value={groupDraftTier}
                              onChange={(e) => {
                                const nextTier = e.target.value as GroupPlanTier;
                                setGroupDraftTier(nextTier);
                                setGroupDraftMaxMembers(getGroupTierDefaultMaxMembers(nextTier));
                              }}
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold"
                            >
                              <option value="free">Grátis (até 2p)</option>
                              <option value="group_2">Pacote 2 Pessoas</option>
                              <option value="group_5">Pacote 5 Pessoas</option>
                              <option value="group_15">Amigos 15 Pessoas</option>
                              <option value="group_50">Amigos 50 Pessoas</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-1">
                              Máx. pessoas
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={500}
                              value={groupDraftMaxMembers}
                              onChange={(e) =>
                                setGroupDraftMaxMembers(Math.max(1, Number(e.target.value) || 2))
                              }
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-1">
                              Status
                            </label>
                            <select
                              value={groupDraftStatus}
                              onChange={(e) => setGroupDraftStatus(e.target.value as PlanStatus)}
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold"
                            >
                              <option value="active">Ativo</option>
                              <option value="pending">Pendente</option>
                              <option value="past_due">Em atraso</option>
                              <option value="canceled">Cancelado</option>
                            </select>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-[10px] font-bold text-slate-500">
                              Validade liberada para o grupo
                            </label>
                            <button
                              type="button"
                              onClick={() => setGroupDraftExpires('')}
                              className="text-[10px] font-bold text-emerald-700 hover:underline"
                            >
                              Sem vencimento (Vitalício)
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {ADMIN_PERIOD_PRESETS.map((preset) => (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() =>
                                  setGroupDraftExpires(addDaysToDateInput(preset.days))
                                }
                                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-emerald-100 text-[10px] font-bold text-slate-700"
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={10}
                            placeholder="DD/MM/AAAA (vazio = vitalício)"
                            value={groupDraftExpires}
                            onChange={(e) => setGroupDraftExpires(maskDateBR(e.target.value))}
                            className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs tabular-nums"
                          />
                        </div>

                        <button
                          type="button"
                          disabled={savingGroupAccessId === group.id}
                          onClick={() => handleSaveGroupAccess(group.id)}
                          className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold"
                        >
                          {savingGroupAccessId === group.id
                            ? 'Salvando...'
                            : 'Salvar acesso do grupo'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* ASAAS SYNC */}
      {section === 'asaas' && (
        <section className="bg-white rounded-3xl border border-amber-200 p-4 space-y-3 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Landmark className="w-4 h-4 text-emerald-600" />
              <h2 className="text-sm font-bold text-slate-900">
                Integração Asaas (Grupo: famicash)
              </h2>
            </div>
            {lastAsaasSync?.balance !== null && lastAsaasSync?.balance !== undefined && (
              <span className="text-xs font-extrabold text-emerald-700 tabular-nums">
                Saldo: {formatCurrency(lastAsaasSync.balance)}
              </span>
            )}
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            Consulte o saldo atual da conta Asaas e importe os recebimentos confirmados como
            receitas no espaço selecionado (com deduplicação automática).
          </p>

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyFamicashGroupSync}
              onChange={(e) => setOnlyFamicashGroupSync(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <span>Importar somente clientes do grupo &quot;famicash&quot;</span>
          </label>

          <button
            type="button"
            disabled={syncingAsaas}
            onClick={handleSyncAsaas}
            className="w-full py-3 px-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${syncingAsaas ? 'animate-spin' : ''}`} />
            <span>
              {syncingAsaas
                ? 'Sincronizando recebimentos Asaas...'
                : 'Sincronizar Recebimentos Asaas como Receitas'}
            </span>
          </button>

          {lastAsaasSync && (
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900">
              Verificados: <strong>{lastAsaasSync.checkedCount}</strong> • Novos lançados:{' '}
              <strong>{lastAsaasSync.importedCount}</strong> (
              {formatCurrency(lastAsaasSync.totalImportedAmount)})
            </div>
          )}
        </section>
      )}

      {/* WHATSAPP EVOLUTION CAMPAIGNS */}
      {section === 'whatsapp' && <SuperAdminWhatsAppPanel />}

      {/* GLOBAL AUDIT LOGS */}
      {section === 'audit' && <AuditHistorySection />}
    </div>
  );
}
