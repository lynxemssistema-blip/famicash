import { useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Link2,
  MessageCircle,
  QrCode,
  RefreshCw,
  Scale,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDateBR, formatDisplayCurrency } from '../lib/format';
import { buildWhatsAppDirectUrl } from '../lib/phone';
import type { SuggestedTransfer } from '../lib/splits';
import { PixSettlementModal } from './PixSettlementModal';

export function GroupSplitPanel() {
  const {
    workspace,
    user,
    members,
    isGroupAdmin,
    groupSplitSummary,
    groupSettlements,
    hideValues,
    rotatePublicSplitToken,
    recordGroupSettlement,
    showToast,
  } = useApp();

  const [selectedTransfer, setSelectedTransfer] = useState<SuggestedTransfer | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [rotatingToken, setRotatingToken] = useState(false);

  if (workspace.type !== 'group') return null;
  const group = workspace.group;

  const memberNameById = new Map(members.map((m) => [m.user_id, m.profile.full_name]));
  const publicUrl = group.public_split_token
    ? `${window.location.origin}/?rateio=${encodeURIComponent(group.public_split_token)}`
    : null;

  async function handleCopyPublicLink() {
    let token = group.public_split_token;
    if (!token) {
      if (!isGroupAdmin) {
        showToast('Peça ao administrador do grupo para ativar o link público do rateio.', 'info');
        return;
      }
      setRotatingToken(true);
      try {
        token = await rotatePublicSplitToken(group.id);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Erro ao gerar link.', 'error');
        return;
      } finally {
        setRotatingToken(false);
      }
    }

    const url = `${window.location.origin}/?rateio=${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      showToast('Link público do rateio copiado! Envie no WhatsApp da turma.');
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      showToast('Link pronto para copiar.', 'info');
    }
  }

  async function handleRotatePublicLink() {
    if (!isGroupAdmin || rotatingToken) return;
    setRotatingToken(true);
    try {
      await rotatePublicSplitToken(group.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao renovar link.', 'error');
    } finally {
      setRotatingToken(false);
    }
  }

  function handleShareSummaryWhatsApp() {
    const lines: string[] = [
      `📊 *Resumo do Rateio — ${group.name}*`,
      `Total rateado: ${formatCurrency(groupSplitSummary.totalSplitExpenses)} (${groupSplitSummary.splitTransactionCount} despesa(s))`,
      '',
    ];
    if (groupSplitSummary.suggestedTransfers.length === 0) {
      lines.push('✅ Tudo quitado no grupo!');
    } else {
      lines.push('*Acertos sugeridos:*');
      for (const tr of groupSplitSummary.suggestedTransfers) {
        lines.push(`• ${tr.fromName} → ${tr.toName}: *${formatCurrency(tr.amount)}*`);
      }
    }
    if (publicUrl) {
      lines.push(`\nVeja ao vivo com Pix Copia e Cola:\n${publicUrl}`);
    }
    window.open(buildWhatsAppDirectUrl('', lines.join('\n')), '_blank', 'noopener,noreferrer');
  }

  return (
    <div className="space-y-2.5">
      {/* Cabeçalho / Resumo do Rateio */}
      <div className="bg-white rounded-2xl border border-slate-100 p-3 shadow-xs space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <Scale className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-extrabold text-slate-900">Rateio & Acerto Pix</h3>
              {group.group_mode === 'event' && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[9.5px] font-bold">
                  Evento
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {groupSplitSummary.splitTransactionCount} despesa(s) rateada(s) • Total{' '}
              <strong className="text-slate-700">
                {formatDisplayCurrency(groupSplitSummary.totalSplitExpenses, hideValues)}
              </strong>
              {group.event_date && (
                <span className="inline-flex items-center gap-0.5 ml-1.5 text-slate-500">
                  <Calendar className="w-3 h-3" /> {formatDateBR(group.event_date)}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={handleShareSummaryWhatsApp}
            title="Enviar resumo no WhatsApp"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[10.5px] font-bold shrink-0"
          >
            <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
            <span>Enviar</span>
          </button>
        </div>

        {/* Saldos Individuais */}
        <div className="space-y-1.5">
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
            Saldo por participante ({members.length})
          </p>
          {groupSplitSummary.memberBalances.map((mb) => {
            const isReceives = mb.netBalance > 0.01;
            const isOwes = mb.netBalance < -0.01;
            return (
              <div
                key={mb.userId}
                className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-100"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-800 truncate">
                      {mb.fullName}
                      {mb.userId === user?.id ? ' (Você)' : ''}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                        mb.pixKey
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {mb.pixKey ? 'Pix ✓' : 'Sem Pix'}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 tabular-nums">
                    Pagou {formatDisplayCurrency(mb.totalPaid, hideValues)} • Parte{' '}
                    {formatDisplayCurrency(mb.totalShare, hideValues)}
                  </p>
                </div>
                <span
                  className={`text-xs font-extrabold tabular-nums shrink-0 ${
                    isReceives
                      ? 'text-emerald-600'
                      : isOwes
                      ? 'text-rose-600'
                      : 'text-slate-500'
                  }`}
                >
                  {isReceives
                    ? `+${formatDisplayCurrency(mb.netBalance, hideValues)}`
                    : isOwes
                    ? formatDisplayCurrency(mb.netBalance, hideValues)
                    : 'Quitado'}
                </span>
              </div>
            );
          })}
        </div>

        {/* Acertos Sugeridos (Mínimo de Transferências) */}
        <div className="pt-2 border-t border-slate-100 space-y-1.5">
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
            Transferências simplificadas para quitar tudo
          </p>
          {groupSplitSummary.suggestedTransfers.length === 0 ? (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5 flex items-center gap-2 text-xs text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                {groupSplitSummary.splitTransactionCount === 0
                  ? 'Nenhuma despesa com rateio ainda. Ao lançar uma despesa no grupo, ative "Rateio do Grupo".'
                  : 'Tudo acertado! Nenhuma pendência no grupo.'}
              </span>
            </div>
          ) : (
            <div className="space-y-1.5">
              {groupSplitSummary.suggestedTransfers.map((tr) => {
                const involvesMe = tr.fromUserId === user?.id || tr.toUserId === user?.id;
                const canConfirm = involvesMe || isGroupAdmin;
                return (
                  <div
                    key={`${tr.fromUserId}->${tr.toUserId}`}
                    className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 ${
                      involvesMe
                        ? 'bg-emerald-50/70 border-emerald-200'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 flex items-center gap-1 flex-wrap">
                        <span className="truncate">{tr.fromName}</span>
                        <ArrowRight className="w-3 h-3 text-emerald-600 shrink-0" />
                        <span className="truncate">{tr.toName}</span>
                      </p>
                      <p className="text-xs font-extrabold text-emerald-700 tabular-nums mt-0.5">
                        {formatDisplayCurrency(tr.amount, hideValues)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedTransfer(tr)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shrink-0 transition-colors"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>{canConfirm ? 'Acertar Pix' : 'Ver Pix'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Link Público Somente-Leitura para Convidados */}
        <div className="pt-2 border-t border-slate-100 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
              <Link2 className="w-3.5 h-3.5 text-sky-600" />
              <span>Link Público do Rateio (Convidados)</span>
            </div>
            {isGroupAdmin && publicUrl && (
              <button
                type="button"
                onClick={handleRotatePublicLink}
                disabled={rotatingToken}
                className="text-[10px] font-semibold text-slate-500 hover:text-slate-800 inline-flex items-center gap-0.5"
              >
                <RefreshCw className={`w-3 h-3 ${rotatingToken ? 'animate-spin' : ''}`} />
                <span>Renovar</span>
              </button>
            )}
          </div>
          <p className="text-[10.5px] text-slate-500">
            Quem ainda não tem conta vê apenas quanto cada participante pagou/deve e o Pix Copia e Cola deste evento.
          </p>
          <button
            type="button"
            onClick={handleCopyPublicLink}
            disabled={rotatingToken}
            className="w-full py-2 px-3 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-900 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>
              {copiedLink
                ? 'Link público copiado!'
                : publicUrl
                ? 'Copiar Link Público do Rateio'
                : isGroupAdmin
                ? 'Gerar & Copiar Link Público do Rateio'
                : 'Aguardando Admin ativar Link Público'}
            </span>
          </button>
        </div>
      </div>

      {/* Histórico de Acertos Registrados */}
      {groupSettlements.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-100 p-3 shadow-xs space-y-1.5">
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
            <Users className="w-3.5 h-3.5 text-emerald-600" />
            <span>Acertos Realizados ({groupSettlements.length})</span>
          </p>
          {groupSettlements.slice(0, 8).map((st) => (
            <div
              key={st.id}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 text-[11px]"
            >
              <div className="min-w-0">
                <p className="font-semibold text-slate-800 truncate">
                  {memberNameById.get(st.from_user_id) || 'Integrante'} →{' '}
                  {memberNameById.get(st.to_user_id) || 'Integrante'}
                </p>
                <p className="text-[10px] text-slate-400 truncate">
                  {st.paid_at ? formatDateBR(st.paid_at.slice(0, 10)) : ''} {st.notes ? `• ${st.notes}` : ''}
                </p>
              </div>
              <span className="font-extrabold text-emerald-700 tabular-nums shrink-0">
                {formatDisplayCurrency(st.amount, hideValues)}
              </span>
            </div>
          ))}
        </div>
      )}

      <PixSettlementModal
        open={Boolean(selectedTransfer)}
        transfer={selectedTransfer}
        groupName={group.name}
        canConfirm={
          Boolean(selectedTransfer) &&
          (isGroupAdmin ||
            selectedTransfer?.fromUserId === user?.id ||
            selectedTransfer?.toUserId === user?.id)
        }
        onConfirmPaid={async ({ pixPayload, mirrorToLedger, notes }) => {
          if (!selectedTransfer) return;
          await recordGroupSettlement({
            group_id: group.id,
            from_user_id: selectedTransfer.fromUserId,
            to_user_id: selectedTransfer.toUserId,
            amount: selectedTransfer.amount,
            status: 'paid',
            pix_payload: pixPayload,
            notes,
            mirror_to_ledger: mirrorToLedger,
          });
        }}
        onClose={() => setSelectedTransfer(null)}
      />
    </div>
  );
}
