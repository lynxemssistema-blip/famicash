import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  Copy,
  Loader2,
  QrCode,
  Scale,
  Wallet,
} from 'lucide-react';
import { formatCurrency, formatDateBR } from '../lib/format';
import { generatePixBrCode } from '../lib/pixBrCode';
import {
  fetchPublicSplitSummary,
  type PublicSplitSummaryResponse,
} from '../services/whatsappAssistantService';
import { PixSettlementModal } from './PixSettlementModal';
import type { SuggestedTransfer } from '../lib/splits';

interface PublicSplitViewProps {
  token: string;
  onExitToApp: () => void;
}

export function PublicSplitView({ token, onExitToApp }: PublicSplitViewProps) {
  const [data, setData] = useState<PublicSplitSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTransfer, setActiveTransfer] = useState<SuggestedTransfer | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchPublicSplitSummary(token)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Erro ao carregar rateio.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  async function handleQuickCopyPix(idx: number, t: PublicSplitSummaryResponse['transfers'][number]) {
    if (!t.to_pix_key_type || !t.to_pix_key) return;
    try {
      const code = generatePixBrCode({
        pixKeyType: t.to_pix_key_type,
        pixKey: t.to_pix_key,
        merchantName: t.to_name,
        merchantCity: t.to_pix_city || 'BRASIL',
        amount: t.amount,
        description: `Rateio ${data?.group.name ?? 'FamiCash'}`,
      });
      await navigator.clipboard.writeText(code);
      setCopiedIdx(idx);
      window.setTimeout(() => setCopiedIdx(null), 2200);
    } catch {
      // ignore
    }
  }

  return (
    <div className="min-h-screen bg-slate-100">
      <div className="max-w-md mx-auto min-h-screen bg-slate-50 flex flex-col">
        <header className="bg-emerald-950 text-white px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-emerald-500 flex items-center justify-center">
              <Wallet className="w-4 h-4 text-white" />
            </span>
            <div>
              <p className="text-xs font-extrabold tracking-tight">FamiCash • Rateio ao Vivo</p>
              <p className="text-[10px] text-emerald-300">Visualização pública de convidados</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onExitToApp}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-[11px] font-bold"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Entrar no App</span>
          </button>
        </header>

        <main className="p-3 space-y-3 flex-1">
          {loading ? (
            <div className="bg-white rounded-2xl border border-slate-100 p-8 flex flex-col items-center gap-2 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
              <p className="text-xs font-medium">Carregando rateio do grupo...</p>
            </div>
          ) : error || !data ? (
            <div className="bg-white rounded-2xl border border-rose-200 p-5 text-center space-y-2">
              <AlertCircle className="w-7 h-7 text-rose-500 mx-auto" />
              <p className="text-sm font-bold text-slate-900">Link indisponível</p>
              <p className="text-xs text-slate-600">{error || 'Rateio não encontrado.'}</p>
              <button
                type="button"
                onClick={onExitToApp}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
              >
                Abrir FamiCash
              </button>
            </div>
          ) : (
            <>
              <div className="bg-white rounded-2xl border border-slate-100 p-3.5 shadow-xs space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h1 className="text-base font-extrabold text-slate-900 flex items-center gap-1.5">
                      <Scale className="w-4 h-4 text-emerald-600" />
                      <span>{data.group.name}</span>
                    </h1>
                    {data.group.event_date && (
                      <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                        <Calendar className="w-3 h-3" /> {formatDateBR(data.group.event_date)}
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-semibold text-slate-400">Total rateado</p>
                    <p className="text-base font-extrabold text-emerald-700 tabular-nums">
                      {formatCurrency(data.total_split_expenses)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Acertos sugeridos */}
              <div className="bg-white rounded-2xl border border-slate-100 p-3.5 shadow-xs space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Quem paga para quem ({data.transfers.length})
                </p>
                {data.transfers.length === 0 ? (
                  <p className="text-xs text-emerald-700 font-semibold">Tudo quitado no grupo!</p>
                ) : (
                  <div className="space-y-2">
                    {data.transfers.map((tr, idx) => (
                      <div
                        key={`${tr.from_name}-${tr.to_name}-${idx}`}
                        className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-slate-900 flex items-center gap-1 flex-wrap">
                            <span>{tr.from_name}</span>
                            <ArrowRight className="w-3 h-3 text-emerald-600" />
                            <span>{tr.to_name}</span>
                          </p>
                          <span className="text-xs font-extrabold text-emerald-700 tabular-nums">
                            {formatCurrency(tr.amount)}
                          </span>
                        </div>
                        {tr.to_pix_key && tr.to_pix_key_type && (
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleQuickCopyPix(idx, tr)}
                              className="py-1.5 px-2.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center gap-1"
                            >
                              {copiedIdx === idx ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copiedIdx === idx ? 'Copiado!' : 'Copiar Pix'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setActiveTransfer({
                                  fromUserId: `pub-from-${idx}`,
                                  fromName: tr.from_name,
                                  toUserId: `pub-to-${idx}`,
                                  toName: tr.to_name,
                                  toPixKeyType: tr.to_pix_key_type,
                                  toPixKey: tr.to_pix_key,
                                  toPixCity: tr.to_pix_city,
                                  amount: tr.amount,
                                })
                              }
                              className="py-1.5 px-2.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-[11px] font-bold flex items-center justify-center gap-1"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                              <span>Ver QR Code</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Resumo por participante */}
              <div className="bg-white rounded-2xl border border-slate-100 p-3.5 shadow-xs space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Participantes ({data.member_balances.length})
                </p>
                {data.member_balances.map((mb) => (
                  <div
                    key={mb.user_id}
                    className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-xl bg-slate-50"
                  >
                    <div>
                      <p className="font-bold text-slate-800">{mb.short_name}</p>
                      <p className="text-[10px] text-slate-500">
                        Pagou {formatCurrency(mb.paid)} • Parte {formatCurrency(mb.share)}
                      </p>
                    </div>
                    <span
                      className={`font-extrabold tabular-nums ${
                        mb.net_balance > 0.01
                          ? 'text-emerald-600'
                          : mb.net_balance < -0.01
                          ? 'text-rose-600'
                          : 'text-slate-500'
                      }`}
                    >
                      {mb.net_balance > 0.01
                        ? `+${formatCurrency(mb.net_balance)}`
                        : mb.net_balance < -0.01
                        ? formatCurrency(mb.net_balance)
                        : 'Quitado'}
                    </span>
                  </div>
                ))}
              </div>

              {/* Despesas */}
              <div className="bg-white rounded-2xl border border-slate-100 p-3.5 shadow-xs space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Despesas rateadas ({data.expenses_count})
                </p>
                {data.expenses.map((ex) => (
                  <div
                    key={ex.id}
                    className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-xl bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800 truncate">{ex.description}</p>
                      <p className="text-[10px] text-slate-500">
                        {formatDateBR(ex.date)} • Pago por {ex.payer_name} ({ex.participants_count}p)
                      </p>
                    </div>
                    <span className="font-bold text-slate-900 tabular-nums shrink-0">
                      {formatCurrency(ex.amount)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl bg-emerald-900 text-white p-3.5 text-center space-y-2">
                <p className="text-xs font-extrabold">Quer lançar gastos e gerenciar seus próprios grupos grátis?</p>
                <button
                  type="button"
                  onClick={() => {
                    if (data.group.invite_code) {
                      window.localStorage.setItem('famicash_pending_invite', data.group.invite_code);
                    }
                    onExitToApp();
                  }}
                  className="w-full py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-extrabold"
                >
                  Criar Conta Grátis no FamiCash
                </button>
              </div>
            </>
          )}
        </main>
      </div>

      <PixSettlementModal
        open={Boolean(activeTransfer)}
        transfer={activeTransfer}
        groupName={data?.group.name ?? 'Rateio'}
        canConfirm={false}
        onClose={() => setActiveTransfer(null)}
      />
    </div>
  );
}
