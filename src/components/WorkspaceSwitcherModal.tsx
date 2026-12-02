import { Check, Lock, Plus, Users, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

interface WorkspaceSwitcherModalProps {
  open: boolean;
  onClose: () => void;
  onOpenGroupAction: () => void;
}

export function WorkspaceSwitcherModal({
  open,
  onClose,
  onOpenGroupAction,
}: WorkspaceSwitcherModalProps) {
  const { workspace, groups, setWorkspaceToPersonal, setWorkspaceToGroup } = useApp();

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-safe space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">Alternar Espaço Financeiro</h2>
            <p className="text-xs text-slate-500">
              Escolha entre suas finanças privadas ou um grupo familiar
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

        <div className="space-y-2.5">
          {/* Personal Workspace */}
          <button
            type="button"
            onClick={() => {
              setWorkspaceToPersonal();
              onClose();
            }}
            className={`w-full flex items-center justify-between p-3.5 rounded-2xl border text-left transition-all ${
              workspace.type === 'personal'
                ? 'border-emerald-500 bg-emerald-50/70'
                : 'border-slate-200 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </span>
              <div>
                <p className="text-sm font-bold text-slate-900">Minha Conta (Individual)</p>
                <p className="text-xs text-slate-500">100% privado — visível só para você</p>
              </div>
            </div>
            {workspace.type === 'personal' && (
              <span className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                <Check className="w-3.5 h-3.5" />
              </span>
            )}
          </button>

          {/* Family Groups */}
          {groups.length > 0 && (
            <div className="pt-1 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">
                Grupos Familiares
              </p>
              {groups.map(({ group, membership }) => {
                const selected = workspace.type === 'group' && workspace.group.id === group.id;
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => {
                      setWorkspaceToGroup(group.id);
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

        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenGroupAction();
          }}
          className="w-full py-3.5 px-4 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all"
        >
          <Plus className="w-4 h-4 text-emerald-400" />
          <span>Criar ou Entrar em um Grupo</span>
        </button>
      </div>
    </div>
  );
}
