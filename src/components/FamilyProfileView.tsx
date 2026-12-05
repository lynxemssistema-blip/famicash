import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  Check,
  Copy,
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  Landmark,
  Loader2,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Share2,
  Shield,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  buildInviteLink,
  buildWhatsAppShareUrl,
  formatCurrency,
  parseCurrencyInput,
} from '../lib/format';
import { compressAvatarImage } from '../lib/imageCompress';
import {
  PRO_ANNUAL_DISCOUNT_PERCENT,
  PRO_MONTHLY_PRICE,
  PRO_YEARLY_PRICE,
} from '../lib/plans';
import { syncAsaasReceivedPayments, type AsaasSyncResult } from '../services/asaasService';
import { getDemoUsers } from '../services/demoService';
import type { BillingPlanKey } from '../types/database';
import { AuditHistorySection } from './AuditHistorySection';
import { Avatar } from './Avatar';
import { CategoryManagerPanel } from './CategoryManagerPanel';

interface FamilyProfileViewProps {
  onOpenGroupAction: (mode?: 'personal' | 'create' | 'join') => void;
  onOpenSubscription: (plan?: BillingPlanKey) => void;
}

export function FamilyProfileView({
  onOpenGroupAction,
  onOpenSubscription,
}: FamilyProfileViewProps) {
  const {
    mode,
    user,
    profile,
    workspace,
    personalAccounts,
    sharedGroups,
    isSharedGroup,
    members,
    isGroupAdmin,
    isSuperAdmin,
    isPro,
    allProfiles,
    setWorkspaceToPersonal,
    setWorkspaceToGroup,
    openWorkspaceSelection,
    updateProfile,
    completePasswordChange,
    updateGroupBudget,
    regenerateInviteCode,
    toggleMemberBalanceVisibility,
    removeGroupMember,
    setUserPlanBySuperAdmin,
    refreshWorkspaceData,
    switchDemoProfile,
    resetDemo,
    signOut,
    showToast,
  } = useApp();

  const [fullNameInput, setFullNameInput] = useState(profile?.full_name ?? '');
  const [personalBudgetInput, setPersonalBudgetInput] = useState(
    profile?.monthly_budget_limit ? String(profile.monthly_budget_limit).replace('.', ',') : ''
  );
  const [groupBudgetInput, setGroupBudgetInput] = useState(
    workspace.type === 'group' && workspace.group.monthly_budget_limit
      ? String(workspace.group.monthly_budget_limit).replace('.', ',')
      : ''
  );
  const [copiedCode, setCopiedCode] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingBudget, setSavingBudget] = useState(false);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [syncingAsaas, setSyncingAsaas] = useState(false);
  const [onlyFamicashGroupSync, setOnlyFamicashGroupSync] = useState(true);
  const [lastAsaasSync, setLastAsaasSync] = useState<AsaasSyncResult | null>(null);
  const [togglingUserPlanId, setTogglingUserPlanId] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const demoUsers = mode === 'demo' ? getDemoUsers() : [];
  const isGroup = isSharedGroup;
  const isExtraPrivateAccount = workspace.type === 'group' && !isSharedGroup;

  async function handleCopy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(true);
      showToast(`${label} copiado!`);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      showToast('Não foi possível copiar automaticamente.', 'error');
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await updateProfile({
        full_name: fullNameInput.trim() || profile?.full_name || 'Usuário',
        monthly_budget_limit: parseCurrencyInput(personalBudgetInput),
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar perfil.', 'error');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSaveGroupBudget(e: FormEvent) {
    e.preventDefault();
    if (workspace.type !== 'group') return;
    setSavingBudget(true);
    try {
      await updateGroupBudget(workspace.group.id, parseCurrencyInput(groupBudgetInput));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar orçamento.', 'error');
    } finally {
      setSavingBudget(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (newPasswordInput.length < 6) {
      showToast('A nova senha deve ter no mínimo 6 caracteres.', 'error');
      return;
    }
    if (newPasswordInput !== confirmPasswordInput) {
      showToast('As duas senhas digitadas não conferem.', 'error');
      return;
    }
    setSavingPassword(true);
    try {
      await completePasswordChange(newPasswordInput);
      setNewPasswordInput('');
      setConfirmPasswordInput('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao alterar senha.', 'error');
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleAvatarSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSavingAvatar(true);
    try {
      const avatarDataUrl = await compressAvatarImage(file);
      await updateProfile({ avatar_url: avatarDataUrl });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Não foi possível salvar a foto de perfil.',
        'error'
      );
    } finally {
      setSavingAvatar(false);
    }
  }

  async function handleRemoveAvatar() {
    if (!profile?.avatar_url) return;
    setSavingAvatar(true);
    try {
      await updateProfile({ avatar_url: null });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Não foi possível remover a foto de perfil.',
        'error'
      );
    } finally {
      setSavingAvatar(false);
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
          ? `${res.importedCount} recebimento(s) importado(s) do Asaas (${formatCurrency(res.totalImportedAmount)})!`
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

  async function handleToggleUserPlan(targetUserId: string, currentTier: string | undefined) {
    setTogglingUserPlanId(targetUserId);
    try {
      await setUserPlanBySuperAdmin(targetUserId, currentTier === 'pro' ? 'free' : 'pro');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar plano do usuário.', 'error');
    } finally {
      setTogglingUserPlanId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* EXTRA PRIVATE ACCOUNT MANAGEMENT SECTION */}
      {isExtraPrivateAccount && workspace.type === 'group' && (
        <section className="space-y-3">
          <div className="rounded-3xl bg-gradient-to-br from-emerald-900 to-slate-900 text-white p-5 shadow-lg space-y-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
              <Lock className="w-3.5 h-3.5" />
              Conta Individual Privada
            </span>
            <h2 className="text-lg font-extrabold font-display">{workspace.group.name}</h2>
            <p className="text-xs text-emerald-100/80">
              Esta conta individual pertence apenas ao seu login. Os dados não se misturam com sua conta principal nem com grupos.
            </p>
          </div>

          <div className="bg-white rounded-3xl border border-slate-100 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Teto Mensal desta Conta</h3>
              <span className="text-xs font-bold text-emerald-700 tabular-nums">
                {formatCurrency(workspace.group.monthly_budget_limit)}
              </span>
            </div>
            <form onSubmit={handleSaveGroupBudget} className="flex gap-2">
              <input
                type="text"
                inputMode="decimal"
                value={groupBudgetInput}
                onChange={(e) => setGroupBudgetInput(e.target.value)}
                placeholder="Ex.: 3500,00"
                className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="submit"
                disabled={savingBudget}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
              >
                {savingBudget ? 'Salvando...' : 'Atualizar'}
              </button>
            </form>
          </div>
        </section>
      )}

      {/* GROUP MANAGEMENT SECTION (when active workspace is a shared group) */}
      {isGroup && workspace.type === 'group' && (
        <section className="space-y-4">
          {/* Invite Card */}
          <div className="rounded-3xl bg-gradient-to-br from-sky-900 to-slate-900 text-white p-5 shadow-lg space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-sky-300">
                  <Users className="w-3.5 h-3.5" />
                  Grupo Compartilhado
                </span>
                <h2 className="text-lg font-extrabold mt-0.5 font-display">{workspace.group.name}</h2>
              </div>
              {isGroupAdmin && (
                <button
                  type="button"
                  onClick={() => regenerateInviteCode(workspace.group.id)}
                  title="Gerar novo código de convite"
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-sky-200 transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="bg-black/25 rounded-2xl p-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] text-sky-200/80">Código de Convite</p>
                <p className="text-xl font-mono font-extrabold tracking-widest text-white">
                  {workspace.group.invite_code}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(workspace.group.invite_code, 'Código de convite')}
                className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold flex items-center gap-1.5"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>Copiar</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  handleCopy(buildInviteLink(workspace.group.invite_code), 'Link de convite')
                }
                className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Copiar Link</span>
              </button>
              <a
                href={buildWhatsAppShareUrl(workspace.group.name, workspace.group.invite_code)}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Convidar WhatsApp</span>
              </a>
            </div>
          </div>

          {/* Group Budget (Admin editable) */}
          <div className="bg-white rounded-3xl border border-slate-100 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Orçamento Mensal do Grupo</h3>
              <span className="text-xs font-bold text-emerald-700 tabular-nums">
                {formatCurrency(workspace.group.monthly_budget_limit)}
              </span>
            </div>

            {isGroupAdmin ? (
              <form onSubmit={handleSaveGroupBudget} className="flex gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  value={groupBudgetInput}
                  onChange={(e) => setGroupBudgetInput(e.target.value)}
                  placeholder="Ex.: 6500,00"
                  className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <button
                  type="submit"
                  disabled={savingBudget}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                >
                  {savingBudget ? 'Salvando...' : 'Atualizar'}
                </button>
              </form>
            ) : (
              <p className="text-xs text-slate-500">
                Definido pelo administrador do grupo para orientar o Semáforo de Realidade.
              </p>
            )}
          </div>

          {/* Members List & Visibility Permissions */}
          <div className="bg-white rounded-3xl border border-slate-100 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Integrantes ({members.length})
              </h3>
              <span className="text-[11px] text-slate-400">Permissões de saldo</span>
            </div>

            <div className="space-y-2.5">
              {members.map((member) => {
                const isSelf = member.user_id === user?.id;
                const isMemberAdmin = member.role === 'admin';

                return (
                  <div
                    key={member.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-100"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar
                        name={member.profile.full_name}
                        avatarUrl={member.profile.avatar_url}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {member.profile.full_name} {isSelf ? '(Você)' : ''}
                          </p>
                          {isMemberAdmin && (
                            <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 truncate">
                          {isMemberAdmin ? 'Patriarca / Admin' : 'Membro'} •{' '}
                          {isMemberAdmin || member.can_view_group_balance
                            ? 'Vê saldo total'
                            : 'Saldo oculto'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isGroupAdmin && !isMemberAdmin && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              toggleMemberBalanceVisibility(
                                member.id,
                                !member.can_view_group_balance
                              )
                            }
                            title={
                              member.can_view_group_balance
                                ? 'Ocultar saldo consolidado para este membro'
                                : 'Liberar saldo consolidado para este membro'
                            }
                            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                              member.can_view_group_balance
                                ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                            }`}
                          >
                            {member.can_view_group_balance ? (
                              <>
                                <Eye className="w-3.5 h-3.5" />
                                <span>Visível</span>
                              </>
                            ) : (
                              <>
                                <EyeOff className="w-3.5 h-3.5" />
                                <span>Oculto</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => removeGroupMember(member.id, false)}
                            aria-label="Remover integrante"
                            className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}

                      {isSelf && !isMemberAdmin && (
                        <button
                          type="button"
                          onClick={() => removeGroupMember(member.id, true)}
                          className="px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-700 text-[11px] font-semibold hover:bg-rose-100"
                        >
                          Sair do grupo
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* CATEGORIES MANAGEMENT (per user or per group) */}
      <CategoryManagerPanel />

      {/* MY ACCOUNTS & GROUPS QUICK LIST */}
      <section className="bg-white rounded-3xl border border-slate-100 p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">Minhas Contas Individuais</h3>
          <button
            type="button"
            onClick={() => onOpenGroupAction('personal')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nova Conta</span>
          </button>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setWorkspaceToPersonal()}
            className={`w-full flex items-center justify-between p-3 rounded-2xl border text-left transition-all ${
              workspace.type === 'personal'
                ? 'border-emerald-500 bg-emerald-50/70'
                : 'border-slate-200 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Lock className="w-4 h-4 text-emerald-600 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">Minha Conta (Principal)</p>
                <p className="text-[11px] text-slate-500">100% privada</p>
              </div>
            </div>
            <span className="text-[11px] font-semibold text-emerald-700 shrink-0">
              {workspace.type === 'personal' ? 'Ativo' : 'Abrir'}
            </span>
          </button>

          {personalAccounts.map(({ group }) => (
            <button
              key={group.id}
              type="button"
              onClick={() => setWorkspaceToGroup(group.id)}
              className={`w-full flex items-center justify-between p-3 rounded-2xl border text-left transition-all ${
                workspace.type === 'group' && workspace.group.id === group.id
                  ? 'border-emerald-500 bg-emerald-50/70'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Lock className="w-4 h-4 text-teal-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">{group.name}</p>
                  <p className="text-[11px] text-slate-500">Conta individual privada</p>
                </div>
              </div>
              <span className="text-[11px] font-semibold text-emerald-700 shrink-0">
                {workspace.type === 'group' && workspace.group.id === group.id ? 'Ativo' : 'Abrir'}
              </span>
            </button>
          ))}
        </div>

        <div className="border-t border-slate-100 pt-3 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Meus Grupos Compartilhados</h3>
            <button
              type="button"
              onClick={() => onOpenGroupAction('create')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-800"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Criar / Entrar</span>
            </button>
          </div>

          {sharedGroups.length === 0 ? (
            <p className="text-xs text-slate-500">
              Você ainda não faz parte de nenhum grupo compartilhado. Crie um para família, churrasco, festa ou viagem, ou entre com código de convite.
            </p>
          ) : (
            <div className="space-y-2">
              {sharedGroups.map(({ group, membership }) => (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => setWorkspaceToGroup(group.id)}
                  className={`w-full flex items-center justify-between p-3 rounded-2xl border text-left transition-all ${
                    workspace.type === 'group' && workspace.group.id === group.id
                      ? 'border-sky-500 bg-sky-50/70'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div>
                    <p className="text-xs font-bold text-slate-900">{group.name}</p>
                    <p className="text-[11px] text-slate-500">
                      {membership.role === 'admin' ? 'Patriarca / Admin' : 'Membro'} • {group.invite_code}
                    </p>
                  </div>
                  <span className="text-[11px] font-semibold text-sky-700">
                    {workspace.type === 'group' && workspace.group.id === group.id
                      ? 'Ativo'
                      : 'Abrir'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={openWorkspaceSelection}
          className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200/70 text-slate-700 text-xs font-semibold transition-colors"
        >
          Ir para tela de escolha de conta / grupo
        </button>
      </section>

      {/* PERSONAL PROFILE */}
      <section className="bg-white rounded-3xl border border-slate-100 p-4 space-y-3">
        <input
          ref={avatarInputRef}
          type="file"
          accept="image/*"
          onChange={handleAvatarSelected}
          className="hidden"
        />

        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={savingAvatar}
            onClick={() => avatarInputRef.current?.click()}
            title={profile?.avatar_url ? 'Alterar foto de perfil' : 'Adicionar foto de perfil'}
            aria-label={profile?.avatar_url ? 'Alterar foto de perfil' : 'Adicionar foto de perfil'}
            className="relative group shrink-0 rounded-full focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <Avatar name={profile?.full_name} avatarUrl={profile?.avatar_url} size="lg" />
            <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-emerald-600 text-white border-2 border-white flex items-center justify-center shadow-xs group-hover:bg-emerald-700">
              {savingAvatar ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Camera className="w-3 h-3" />
              )}
            </span>
          </button>

          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-slate-900 truncate">
              {profile?.full_name || 'Minha Conta'}
            </h3>
            <p className="text-xs text-slate-500 truncate">{profile?.email}</p>

            <div className="flex items-center gap-2 mt-1.5 flex-wrap">
              <button
                type="button"
                disabled={savingAvatar}
                onClick={() => avatarInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-semibold transition-colors disabled:opacity-50"
              >
                <Camera className="w-3 h-3" />
                <span>
                  {savingAvatar
                    ? 'Salvando...'
                    : profile?.avatar_url
                    ? 'Alterar foto'
                    : 'Adicionar foto'}
                </span>
              </button>

              {profile?.avatar_url && (
                <button
                  type="button"
                  disabled={savingAvatar}
                  onClick={handleRemoveAvatar}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 text-[11px] font-semibold transition-colors disabled:opacity-50"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Remover</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-3 pt-1">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nome completo</label>
            <input
              type="text"
              value={fullNameInput}
              onChange={(e) => setFullNameInput(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Teto de orçamento individual (R$)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={personalBudgetInput}
              onChange={(e) => setPersonalBudgetInput(e.target.value)}
              placeholder="Ex.: 3200,00"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
          <button
            type="submit"
            disabled={savingProfile}
            className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
          >
            {savingProfile ? 'Salvando...' : 'Salvar Perfil'}
          </button>
        </form>
      </section>

      {/* CHANGE PASSWORD */}
      <section className="bg-white rounded-3xl border border-slate-100 p-4 space-y-3">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-emerald-600" />
          <h3 className="text-sm font-bold text-slate-900">Alterar Minha Senha</h3>
        </div>
        <form onSubmit={handleChangePassword} className="space-y-2.5">
          <input
            type="password"
            value={newPasswordInput}
            onChange={(e) => setNewPasswordInput(e.target.value)}
            placeholder="Nova senha (mín. 6 caracteres)"
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <input
            type="password"
            value={confirmPasswordInput}
            onChange={(e) => setConfirmPasswordInput(e.target.value)}
            placeholder="Confirmar nova senha"
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <button
            type="submit"
            disabled={savingPassword}
            className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
          >
            {savingPassword ? 'Atualizando senha...' : 'Atualizar Senha'}
          </button>
        </form>
      </section>

      {/* MY SUBSCRIPTION PLAN CARD */}
      <section className="bg-white rounded-3xl border border-slate-100 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Crown className="w-4 h-4 text-amber-500" />
            <h3 className="text-sm font-bold text-slate-900">Minha Assinatura FamiCash</h3>
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
              isPro ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {isSuperAdmin ? 'Super Admin' : isPro ? 'Pro Ativo' : 'Grátis Ativo'}
          </span>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          {isPro
            ? 'Todos os recursos Pro (IA na câmera, conciliação bancária, relatórios PDF e grupos ilimitados) estão liberados.'
            : `Você está na Versão Grátis ativa. Assine o FamiCash Pro por ${formatCurrency(
                PRO_MONTHLY_PRICE
              )}/mês ou ${formatCurrency(PRO_YEARLY_PRICE)}/ano (${PRO_ANNUAL_DISCOUNT_PERCENT}% OFF).`}
        </p>

        <div className="flex flex-wrap gap-2">
          {!isPro ? (
            <>
              <button
                type="button"
                onClick={() => onOpenSubscription('pro_monthly')}
                className="flex-1 py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
              >
                Mensal {formatCurrency(PRO_MONTHLY_PRICE)}
              </button>
              <button
                type="button"
                onClick={() => onOpenSubscription('pro_yearly')}
                className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
              >
                Anual {PRO_ANNUAL_DISCOUNT_PERCENT}% OFF ({formatCurrency(PRO_YEARLY_PRICE)})
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => onOpenSubscription('pro_yearly')}
              className="w-full py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-bold transition-colors"
            >
              Gerenciar Assinatura e Cobranças Asaas
            </button>
          )}
        </div>
      </section>

      {/* SUPER ADMIN GLOBAL OVERVIEW */}
      {isSuperAdmin && (
        <section className="bg-amber-50 border border-amber-200 rounded-3xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Crown className="w-4 h-4 text-amber-600" />
              <h3 className="text-xs font-extrabold text-amber-950 uppercase tracking-wider">
                Painel Super Admin (Acesso Total)
              </h3>
            </div>
            <span className="text-[11px] font-bold text-amber-800">
              {allProfiles.length} usuários • {sharedGroups.length} grupos
            </span>
          </div>
          <p className="text-xs text-amber-900/80 leading-relaxed">
            Você tem visão irrestrita de todos os grupos, lançamentos, metas, planos dos usuários e sincronização com o Asaas.
          </p>

          {/* Asaas Integration & Income Sync Box */}
          <div className="bg-white rounded-2xl border border-amber-200/90 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Landmark className="w-4 h-4 text-emerald-600" />
                <span className="text-xs font-bold text-slate-900">
                  Integração Asaas (Grupo: famicash)
                </span>
              </div>
              {lastAsaasSync?.balance !== null && lastAsaasSync?.balance !== undefined && (
                <span className="text-xs font-extrabold text-emerald-700 tabular-nums">
                  Saldo Asaas: {formatCurrency(lastAsaasSync.balance)}
                </span>
              )}
            </div>

            <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer select-none">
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
              className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingAsaas ? 'animate-spin' : ''}`} />
              <span>
                {syncingAsaas
                  ? 'Sincronizando recebimentos Asaas...'
                  : 'Sincronizar Recebimentos Asaas como Receitas'}
              </span>
            </button>

            {lastAsaasSync && (
              <p className="text-[11px] text-slate-600">
                Verificados: <strong>{lastAsaasSync.checkedCount}</strong> • Novos lançados:{' '}
                <strong className="text-emerald-700">{lastAsaasSync.importedCount}</strong> (
                {formatCurrency(lastAsaasSync.totalImportedAmount)})
              </p>
            )}
          </div>

          {allProfiles.length > 0 && (
            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
              {allProfiles.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 bg-white border border-amber-200/80 rounded-xl px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">{p.full_name || p.email}</p>
                    <p className="text-[11px] text-slate-500 truncate">{p.email}</p>
                  </div>
                  {p.is_super_admin ? (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold shrink-0">
                      Super Admin
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={togglingUserPlanId === p.id}
                      onClick={() => handleToggleUserPlan(p.id, p.plan_tier)}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold shrink-0 transition-colors ${
                        p.plan_tier === 'pro'
                          ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {togglingUserPlanId === p.id
                        ? '...'
                        : p.plan_tier === 'pro'
                        ? 'Pro'
                        : 'Grátis'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* AUDIT HISTORY */}
      <AuditHistorySection />

      {/* DEMO MODE MULTI-USER SWITCHER */}
      {mode === 'demo' && (
        <section className="bg-amber-50 border border-amber-200 rounded-3xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-amber-700" />
              <h3 className="text-xs font-bold text-amber-950 uppercase tracking-wider">
                Simulador Multi-Usuário (Demo)
              </h3>
            </div>
            <button
              type="button"
              onClick={resetDemo}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 hover:underline"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Restaurar</span>
            </button>
          </div>
          <p className="text-xs text-amber-900/80 leading-relaxed">
            Alterne instantaneamente entre os integrantes da <strong>Família Silva</strong> para testar privacidade individual, visão de Patriarca e restrição de saldo:
          </p>
          <div className="space-y-1.5">
            {demoUsers.map((du) => {
              const active = du.id === user?.id;
              const roleHint =
                du.email.startsWith('lucas')
                  ? 'Admin / Patriarca'
                  : du.email.startsWith('maria')
                  ? 'Membro (vê saldo)'
                  : 'Membro (saldo oculto)';
              return (
                <button
                  key={du.id}
                  type="button"
                  onClick={() => switchDemoProfile(du.id)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                    active
                      ? 'bg-amber-900 text-white'
                      : 'bg-white border border-amber-200 text-amber-950 hover:bg-amber-100/60'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>{du.full_name}</span>
                  </span>
                  <span className="text-[11px] opacity-80">{roleHint}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* SIGN OUT */}
      <button
        type="button"
        onClick={signOut}
        className="w-full py-3.5 rounded-2xl bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
      >
        <LogOut className="w-4 h-4" />
        <span>Sair da Conta</span>
      </button>
    </div>
  );
}
