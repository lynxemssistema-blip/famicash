import { Check, Lock, Plus, Users, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

interface WorkspaceSwitcherModalProps {
  open: boolean;
  onClose: () => void;
  onOpenGroupAction: (mode?: 'personal' | 'create' | 'join') => void;
}

export function WorkspaceSwitcherModal({
  open,
  onClose,
  onOpenGroupAction,
}: WorkspaceSwitcherModalProps) {
  const {
    workspace,
    personalAccounts,
    sharedGroups,
    confirmWorkspaceSelection,
    openWorkspaceSelection,
  } = useApp();

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-safe space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">Alternar Espaço Financeiro</h2>
            <p className="text-xs text-slate-500">
              Cada conta individual ou grupo possui dados 100% separados
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar seletor"
            className="p-2 rounded-full bg-slate-100 text-slate-500 hover:text-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          {/* Private Accounts Section */}
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 px-1">
              Minhas Contas Individuais (Privadas)
            </p>

            {/* Primary Personal Workspace */}
            <button
              type="button"
              onClick={() => {
                confirmWorkspaceSelection({ type: 'personal' });
                onClose();
              }}
              className={`w-full flex items-center justify-between p-3.5 rounded-2xl border text-left transition-all ${
                workspace.type === 'personal'
                  ? 'border-emerald-500 bg-emerald-50/70'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">
                    Minha Conta (Principal)
                  </p>
                  <p className="text-xs text-slate-500">100% privado — visível só para você</p>
                </div>
              </div>
              {workspace.type === 'personal' && (
                <span className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Check className="w-3.5 h-3.5" />
                </span>
              )}
            </button>

            {/* Extra Isolated Private Accounts */}
            {personalAccounts.map(({ group }) => {
              const selected = workspace.type === 'group' && workspace.group.id === group.id;
              return (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => {
                    confirmWorkspaceSelection({ type: 'group', groupId: group.id });
                    onClose();
                  }}
                  className={`w-full flex items-center justify-between p-3.5 rounded-2xl border text-left transition-all ${
                    selected ? 'border-emerald-500 bg-emerald-50/70' : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
                      <Lock className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{group.name}</p>
                      <p className="text-xs text-slate-500">Conta individual privada separada</p>
                    </div>
                  </div>
                  {selected && (
                    <span className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <Check className="w-3.5 h-3.5" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Shared Groups Section */}
          {sharedGroups.length > 0 && (
            <div className="pt-1 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-sky-700 px-1">
                Grupos Compartilhados
              </p>
              {sharedGroups.map(({ group, membership }) => {
                const selected = workspace.type === 'group' && workspace.group.id === group.id;
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => {
                      confirmWorkspaceSelection({ type: 'group', groupId: group.id });
                      onClose();
                    }}
                    className={`w-full flex items-center justify-between p-3.5 rounded-2xl border text-left transition-all ${
                      selected ? 'border-sky-500 bg-sky-50/70' : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-10 h-10 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0">
                        <Users className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 truncate">
                          Grupo: {group.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {membership.role === 'admin' ? 'Patriarca / Administrador' : 'Membro'} • Código{' '}
                          <span className="font-mono font-semibold">{group.invite_code}</span>
                        </p>
                      </div>
                    </div>
                    {selected && (
                      <span className="w-6 h-6 rounded-full bg-sky-600 text-white flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenGroupAction('personal');
            }}
            className="py-3 px-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>Nova Conta Privada</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenGroupAction('create');
            }}
            className="py-3 px-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition-all"
          >
            <Plus className="w-4 h-4 text-emerald-400" />
            <span>Criar / Entrar Grupo</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            onClose();
            openWorkspaceSelection();
          }}
          className="w-full py-2 text-center text-xs font-semibold text-slate-500 hover:text-slate-800"
        >
          Abrir tela inicial de escolha de espaço
        </button>
      </div>
    </div>
  );
}
