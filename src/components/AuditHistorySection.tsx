import { useMemo, useState } from 'react';
import { History, KeyRound, ReceiptText, RefreshCw, Target, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';

type LogFilter = 'all' | 'auth' | 'transactions' | 'goals' | 'family';

function formatTimestampBR(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function AuditHistorySection() {
  const { auditLogs, refreshAuditLogs, isSuperAdmin } = useApp();
  const [filter, setFilter] = useState<LogFilter>('all');
  const [refreshing, setRefreshing] = useState(false);

  const filtered = useMemo(() => {
    if (filter === 'all') return auditLogs;
    if (filter === 'auth') {
      return auditLogs.filter(
        (l) => l.entity_type === 'auth' || l.entity_type === 'profiles'
      );
    }
    if (filter === 'transactions') {
      return auditLogs.filter((l) => l.entity_type === 'transactions');
    }
    if (filter === 'goals') {
      return auditLogs.filter(
        (l) => l.entity_type === 'goals' || l.entity_type === 'goal_contributions'
      );
    }
    return auditLogs.filter(
      (l) => l.entity_type === 'family_groups' || l.entity_type === 'family_members'
    );
  }, [auditLogs, filter]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await refreshAuditLogs();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <section className="bg-white rounded-3xl border border-slate-100 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-emerald-600" />
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {isSuperAdmin ? 'Histórico Global de Auditoria' : 'Histórico de Atividades'}
            </h3>
            <p className="text-[11px] text-slate-500">
              Acessos, trocas de senha, grupos, metas e lançamentos
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          aria-label="Atualizar histórico"
          className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Category Filter Pills */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {[
          { id: 'all', label: 'Todos' },
          { id: 'auth', label: 'Acessos e Senhas' },
          { id: 'transactions', label: 'Lançamentos' },
          { id: 'goals', label: 'Metas' },
          { id: 'family', label: 'Família' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id as LogFilter)}
            className={`shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-semibold transition-colors ${
              filter === item.id
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <p className="text-xs text-slate-500 text-center py-4">
          Nenhum registro encontrado neste filtro ainda.
        </p>
      ) : (
        <div className="space-y-2 max-h-80 overflow-y-auto pr-0.5">
          {filtered.map((log) => {
            const Icon =
              log.entity_type === 'auth' || log.entity_type === 'profiles'
                ? KeyRound
                : log.entity_type === 'transactions'
                ? ReceiptText
                : log.entity_type === 'goals' || log.entity_type === 'goal_contributions'
                ? Target
                : Users;

            const iconStyle =
              log.entity_type === 'auth' || log.entity_type === 'profiles'
                ? 'bg-amber-50 text-amber-700'
                : log.entity_type === 'transactions'
                ? 'bg-emerald-50 text-emerald-700'
                : log.entity_type === 'goals' || log.entity_type === 'goal_contributions'
                ? 'bg-sky-50 text-sky-700'
                : 'bg-violet-50 text-violet-700';

            const actorLabel = log.actor_name || log.actor_email || 'Sistema';

            return (
              <div
                key={log.id}
                className="flex items-start gap-2.5 p-2.5 rounded-2xl bg-slate-50 border border-slate-100"
              >
                <span
                  className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${iconStyle}`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-900 leading-snug">
                    {log.summary}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                    {actorLabel} • {formatTimestampBR(log.created_at)}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
