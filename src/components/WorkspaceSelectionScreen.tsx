import { ArrowRight, Crown, KeyRound, Lock, LogOut, Plus, ShieldCheck, Users, Wallet } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency } from '../lib/format';
import { Avatar } from './Avatar';

interface WorkspaceSelectionScreenProps {
  onOpenSpaceAction: (mode: 'personal' | 'create' | 'join') => void;
}

export function WorkspaceSelectionScreen({ onOpenSpaceAction }: WorkspaceSelectionScreenProps) {
  const {
    profile,
    user,
    isSuperAdmin,
    allProfiles,
    personalAccounts,
    sharedGroups,
    confirmWorkspaceSelection,
    setActiveTab,
    signOut,
  } = useApp();

  const firstName =
    profile?.full_name?.trim().split(' ')[0] || user?.email?.split('@')[0] || 'Usuário';

  return (
    <div className="min-h-dvh max-w-md mx-auto bg-slate-50 flex flex-col justify-between px-4 py-6">
      <div className="space-y-5">
        {/* Header Bar */}
        <div className="flex items-center justify-between gap-3 bg-white rounded-3xl border border-slate-100 p-4 shadow-xs">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar name={profile?.full_name} avatarUrl={profile?.avatar_url} size="md" />
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-slate-900 truncate">
                Olá, {firstName}! 👋
              </p>
              <p className="text-[11px] text-slate-500 truncate">{profile?.email ?? user?.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={signOut}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 text-xs font-semibold transition-colors shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair</span>
          </button>
        </div>

        {/* Title */}
        <div className="px-1 space-y-1">
          <h1 className="text-xl font-extrabold text-slate-900 font-display leading-tight">
            Para onde deseja ir agora?
          </h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            Escolha qual <strong>conta individual</strong> ou <strong>grupo compartilhado</strong> deseja abrir. Os dados entre eles são 100% separados.
          </p>
        </div>

        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => {
              setActiveTab('admin');
              confirmWorkspaceSelection({ type: 'personal' });
            }}
            className="w-full flex items-center justify-between gap-3 p-4 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 shadow-md text-left transition-all active:scale-[0.99]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-11 h-11 rounded-2xl bg-slate-950 text-amber-300 flex items-center justify-center shrink-0">
                <Crown className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-extrabold truncate">
                  Painel Super Admin (Controle Total)
                </p>
                <p className="text-[11px] font-semibold text-slate-900/80 truncate">
                  {allProfiles.length} usuários • {sharedGroups.length} grupos — prazos grátis e Asaas
                </p>
              </div>
            </div>
            <span className="w-8 h-8 rounded-xl bg-slate-950/15 flex items-center justify-center shrink-0">
              <ArrowRight className="w-4 h-4" />
            </span>
          </button>
        )}

        {/* Section 1: Private Accounts */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>Minhas Contas Individuais (Privadas)</span>
            </h2>
            <button
              type="button"
              onClick={() => onOpenSpaceAction('personal')}
              className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:text-emerald-800"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova conta</span>
            </button>
          </div>

          <div className="space-y-2">
            {/* Primary Personal Wallet */}
            <button
              type="button"
              onClick={() => confirmWorkspaceSelection({ type: 'personal' })}
              className="w-full flex items-center justify-between gap-3 p-4 rounded-2xl bg-white hover:bg-emerald-50/70 border border-emerald-200/80 shadow-xs text-left transition-all active:scale-[0.99]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Wallet className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">
                    Minha Conta (Principal)
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    100% privada • Apenas você vê este painel
                    {profile && profile.monthly_budget_limit > 0
                      ? ` • Teto ${formatCurrency(profile.monthly_budget_limit)}`
                      : ''}
                  </p>
                </div>
              </div>
              <span className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <ArrowRight className="w-4 h-4" />
              </span>
            </button>

            {/* Extra Isolated Private Accounts */}
            {personalAccounts.map(({ group }) => (
              <button
                key={group.id}
                type="button"
                onClick={() => confirmWorkspaceSelection({ type: 'group', groupId: group.id })}
                className="w-full flex items-center justify-between gap-3 p-4 rounded-2xl bg-white hover:bg-emerald-50/70 border border-emerald-200/80 shadow-xs text-left transition-all active:scale-[0.99]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-11 h-11 rounded-2xl bg-teal-600 text-white flex items-center justify-center shrink-0">
                    <Lock className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">{group.name}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      Conta individual separada • 100% privada
                      {group.monthly_budget_limit > 0
                        ? ` • Teto ${formatCurrency(group.monthly_budget_limit)}`
                        : ''}
                    </p>
                  </div>
                </div>
                <span className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <ArrowRight className="w-4 h-4" />
                </span>
              </button>
            ))}

            <button
              type="button"
              onClick={() => onOpenSpaceAction('personal')}
              className="w-full py-2.5 px-3.5 rounded-2xl border border-dashed border-emerald-300 bg-emerald-50/50 hover:bg-emerald-50 text-emerald-800 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Criar outra Conta Individual (ex.: Empresa, Reserva, Loja)</span>
            </button>
          </div>
        </section>

        {/* Section 2: Shared Groups */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" />
              <span>Meus Grupos Compartilhados ({sharedGroups.length})</span>
            </h2>
            <button
              type="button"
              onClick={() => onOpenSpaceAction('create')}
              className="inline-flex items-center gap-1 text-xs font-bold text-sky-700 hover:text-sky-800"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Criar / Entrar</span>
            </button>
          </div>

          {sharedGroups.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-4 text-center space-y-2">
              <p className="text-xs text-slate-500">
                Você ainda não participa de nenhum grupo compartilhado (família, churrasco, viagem ou evento).
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {sharedGroups.map(({ group, membership }) => (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => confirmWorkspaceSelection({ type: 'group', groupId: group.id })}
                  className="w-full flex items-center justify-between gap-3 p-4 rounded-2xl bg-white hover:bg-sky-50/70 border border-sky-200/80 shadow-xs text-left transition-all active:scale-[0.99]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-11 h-11 rounded-2xl bg-sky-600 text-white flex items-center justify-center shrink-0">
                      <Users className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        Grupo: {group.name}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {membership.role === 'admin' ? 'Patriarca / Admin' : 'Membro'} • Código{' '}
                        <span className="font-mono font-semibold">{group.invite_code}</span>
                      </p>
                    </div>
                  </div>
                  <span className="w-8 h-8 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
                    <ArrowRight className="w-4 h-4" />
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onOpenSpaceAction('create')}
              className="py-2.5 px-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5 text-emerald-400" />
              <span>Criar Grupo</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenSpaceAction('join')}
              className="py-2.5 px-3 rounded-2xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <KeyRound className="w-3.5 h-3.5 text-sky-600" />
              <span>Entrar com Código</span>
            </button>
          </div>
        </section>
      </div>

      <div className="pt-6">
        <div className="rounded-2xl bg-white border border-slate-100 p-3 flex items-start gap-2.5 text-[11px] text-slate-500">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>
            Lançamentos, extratos bancários, contas, metas, programações e categorias de cada conta ou grupo nunca se misturam.
          </span>
        </div>
      </div>
    </div>
  );
}
