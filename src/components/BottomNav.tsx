import { Home, ListOrdered, Plus, Target, Users } from 'lucide-react';
import { useApp, type NavTab } from '../context/AppContext';

interface BottomNavProps {
  onOpenQuickAdd: () => void;
}

export function BottomNav({ onOpenQuickAdd }: BottomNavProps) {
  const { activeTab, setActiveTab, isSharedGroup, activeGuideStep } = useApp();

  const pulseQuickAdd = activeGuideStep?.targetHint === 'quick_add';
  const pulsePlansTab =
    Boolean(activeGuideStep?.targetHint.startsWith('planning_')) && activeTab !== 'goals';
  const pulseFamilyTab =
    Boolean(activeGuideStep?.targetHint.startsWith('family_')) && activeTab !== 'family';

  const leftTabs: { id: NavTab; label: string; Icon: typeof Home }[] = [
    { id: 'home', label: 'Início', Icon: Home },
    { id: 'ledger', label: 'Extrato', Icon: ListOrdered },
  ];

  const rightTabs: { id: NavTab; label: string; Icon: typeof Home }[] = [
    { id: 'goals', label: 'Planos', Icon: Target },
    {
      id: 'family',
      label: isSharedGroup ? 'Grupo' : 'Perfil',
      Icon: Users,
    },
  ];

  return (
    <nav
      aria-label="Navegação principal"
      className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/80 pb-safe"
    >
      <div className="grid grid-cols-5 items-center px-1.5 pt-1 pb-0.5">
        {leftTabs.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl transition-colors ${
                active ? 'text-emerald-600' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'stroke-[2.4]' : 'stroke-2'}`} />
              <span className="text-[9.5px] font-bold">{label}</span>
            </button>
          );
        })}

        {/* Central Floating Action Button (+) */}
        <div className="relative flex justify-center">
          {pulseQuickAdd && activeGuideStep && (
            <span className="absolute -top-9 px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[8.5px] font-extrabold whitespace-nowrap shadow-xs pointer-events-none">
              Passo {activeGuideStep.order}
            </span>
          )}
          <button
            type="button"
            onClick={onOpenQuickAdd}
            aria-label="Novo lançamento"
            className={`-mt-5 w-12 h-12 rounded-full bg-gradient-to-br from-emerald-500 to-emerald-700 text-white shadow-lg shadow-emerald-600/35 flex items-center justify-center active:scale-95 transition-transform border-[3px] border-white ${
              pulseQuickAdd ? 'guide-pulse-target' : ''
            }`}
          >
            <Plus className="w-6 h-6 stroke-[2.5]" />
          </button>
        </div>

        {rightTabs.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          const isGuided =
            (id === 'goals' && pulsePlansTab) || (id === 'family' && pulseFamilyTab);
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl transition-colors ${
                isGuided
                  ? 'guide-pulse-target bg-emerald-50/90 text-emerald-700'
                  : active
                  ? 'text-emerald-600'
                  : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              {isGuided && (
                <span className="absolute top-1 right-3.5 w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
              )}
              <Icon className={`w-4 h-4 ${active || isGuided ? 'stroke-[2.4]' : 'stroke-2'}`} />
              <span className="text-[9.5px] font-bold">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
