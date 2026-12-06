import { ChevronDown, ChevronLeft, ChevronRight, Crown, Eye, EyeOff, Lock, LogOut, Sparkles, TrendingUp, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatMonthYear } from '../lib/format';
import { Avatar } from './Avatar';

interface HeaderProps {
  onOpenSwitcher: () => void;
}

export function Header({ onOpenSwitcher }: HeaderProps) {
  const {
    workspace,
    isSharedGroup,
    isPrivateAccount,
    period,
    changeMonth,
    mode,
    profile,
    isSuperAdmin,
    activeTab,
    setActiveTab,
    hideValues,
    toggleHideValues,
    signOut,
  } = useApp();

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80 pt-safe">
      <div className="px-3 py-2 space-y-1.5">
        <div className="flex items-center justify-between gap-1.5">
          {/* Workspace Switcher Trigger */}
          <button
            type="button"
            onClick={onOpenSwitcher}
            className="flex items-center gap-2 min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200/70 active:scale-[0.98] transition-all text-left"
          >
            <span
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                isPrivateAccount
                  ? 'bg-emerald-600 text-white'
                  : 'bg-sky-600 text-white'
              }`}
            >
              {isPrivateAccount ? <Lock className="w-3.5 h-3.5" /> : <Users className="w-3.5 h-3.5" />}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-0.5">
                <span className="text-xs font-bold text-slate-900 truncate max-w-[120px]">
                  {workspace.type === 'personal'
                    ? 'Minha Conta'
                    : isSharedGroup
                    ? `Grupo: ${workspace.group.name}`
                    : workspace.group.name}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              </div>
              <p className="text-[10px] font-medium text-slate-500 truncate leading-tight">
                {isPrivateAccount
                  ? 'Conta Individual (Privado)'
                  : workspace.type === 'group' && workspace.membership.role === 'admin'
                  ? 'Patriarca / Admin'
                  : 'Membro da Família'}
              </p>
            </div>
          </button>

          {/* Privacy Eye, Investments, Super Admin, Demo badge or user avatar + Logoff */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={toggleHideValues}
              title={hideValues ? 'Mostrar saldos e valores' : 'Ocultar saldos e valores'}
              aria-label={hideValues ? 'Mostrar saldos e valores' : 'Ocultar saldos e valores'}
              className={`p-1.5 rounded-lg transition-colors ${
                hideValues
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
              }`}
            >
              {hideValues ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'investments' ? 'home' : 'investments')}
              title="Simulador de Investimentos Grátis"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-extrabold transition-all ${
                activeTab === 'investments'
                  ? 'bg-emerald-600 text-white ring-2 ring-emerald-300 shadow-xs'
                  : 'bg-emerald-100 hover:bg-emerald-200 text-emerald-900'
              }`}
            >
              <TrendingUp className="w-3 h-3" />
              <span>Investir</span>
            </button>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab(activeTab === 'admin' ? 'home' : 'admin')}
                title="Abrir página do Super Admin"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-extrabold transition-all ${
                  activeTab === 'admin'
                    ? 'bg-amber-500 text-slate-950 ring-2 ring-amber-300 shadow-xs'
                    : 'bg-amber-100 hover:bg-amber-200 text-amber-900'
                }`}
              >
                <Crown className="w-3 h-3 text-amber-700" />
                <span className="hidden sm:inline">Super Admin</span>
                <span className="sm:hidden">Admin</span>
              </button>
            )}
            {mode === 'demo' ? (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-amber-100 text-amber-900 text-[10px] font-semibold">
                <Sparkles className="w-3 h-3 text-amber-600" />
                Demo
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('family')}
                title="Meu perfil"
                aria-label="Abrir meu perfil"
                className="inline-flex items-center gap-1 rounded-full hover:opacity-85 transition-opacity"
              >
                <Avatar name={profile?.full_name} avatarUrl={profile?.avatar_url} size="sm" />
              </button>
            )}
            <button
              type="button"
              onClick={signOut}
              title="Sair da conta"
              aria-label="Sair da conta"
              className="inline-flex items-center gap-1 p-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 text-[10px] font-semibold transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Month Selector */}
        <div className="flex items-center justify-between bg-slate-50 rounded-lg px-1.5 py-1 border border-slate-200/60">
          <button
            type="button"
            onClick={() => changeMonth(-1)}
            aria-label="Mês anterior"
            className="p-1 rounded-md text-slate-600 hover:bg-white hover:shadow-xs transition-all"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-bold text-slate-700 tracking-wide">
            {formatMonthYear(period.year, period.month)}
          </span>
          <button
            type="button"
            onClick={() => changeMonth(1)}
            aria-label="Próximo mês"
            className="p-1 rounded-md text-slate-600 hover:bg-white hover:shadow-xs transition-all"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
