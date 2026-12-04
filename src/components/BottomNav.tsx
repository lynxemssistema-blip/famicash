import { Home, ListOrdered, Plus, Target, Users } from 'lucide-react';
import { useApp, type NavTab } from '../context/AppContext';

interface BottomNavProps {
  onOpenQuickAdd: () => void;
}

export function BottomNav({ onOpenQuickAdd }: BottomNavProps) {
  const { activeTab, setActiveTab, workspace } = useApp();

  const leftTabs: { id: NavTab; label: string; Icon: typeof Home }[] = [
    { id: 'home', label: 'Início', Icon: Home },
    { id: 'ledger', label: 'Extrato', Icon: ListOrdered },
  ];

  const rightTabs: { id: NavTab; label: string; Icon: typeof Home }[] = [
    { id: 'goals', label: 'Planos', Icon: Target },
    {
      id: 'family',
      label: workspace.type === 'group' ? 'Grupo' : 'Perfil',
      Icon: Users,
    },
  ];

  return (
    <nav
      aria-label="Navegação principal"
      className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/80 pb-safe"
    >
      <div className="grid grid-cols-5 items-center px-2 pt-1.5 pb-1">
        {leftTabs.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-colors ${
                active ? 'text-emerald-600' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              <Icon className={`w-5 h-5 ${active ? 'stroke-[2.4]' : 'stroke-2'}`} />
              <span className="text-[10px] font-bold">{label}</span>
            </button>
          );
        })}

        {/* Central Floating Action Button (+) */}
        <div className="flex justify-center">
          <button
            type="button"
            onClick={onOpenQuickAdd}
            aria-label="Novo lançamento"
            className="-mt-7 w-14 h-14 rounded-full bg-gradient-to-br from-emerald-500 to-emerald-700 text-white shadow-lg shadow-emerald-600/35 flex items-center justify-center active:scale-95 transition-transform border-4 border-white"
          >
            <Plus className="w-7 h-7 stroke-[2.5]" />
          </button>
        </div>

        {rightTabs.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-colors ${
                active ? 'text-emerald-600' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              <Icon className={`w-5 h-5 ${active ? 'stroke-[2.4]' : 'stroke-2'}`} />
              <span className="text-[10px] font-bold">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
