import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Check, CheckCircle2, Copy, Loader2, MessageCircle, QrCode, X } from 'lucide-react';
import { formatCurrency } from '../lib/format';
import { buildWhatsAppDirectUrl } from '../lib/phone';
import { formatPixKeyDisplay, generatePixBrCode, PIX_KEY_TYPE_LABELS } from '../lib/pixBrCode';
import type { SuggestedTransfer } from '../lib/splits';

interface PixSettlementModalProps {
  open: boolean;
  transfer: SuggestedTransfer | null;
  groupName: string;
  canConfirm: boolean;
  onConfirmPaid?: (params: { pixPayload: string | null; mirrorToLedger: boolean; notes: string }) => Promise<void>;
  onClose: () => void;
}

export function PixSettlementModal({
  open,
  transfer,
  groupName,
  canConfirm,
  onConfirmPaid,
  onClose,
}: PixSettlementModalProps) {
  const [qrSvg, setQrSvg] = useState<string>('');
  const [copiedPix, setCopiedPix] = useState(false);
  const [mirrorToLedger, setMirrorToLedger] = useState(true);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const hasValidPix = Boolean(transfer?.toPixKeyType && transfer?.toPixKey);

  const pixPayload = useMemo(() => {
    if (!transfer || !transfer.toPixKeyType || !transfer.toPixKey) return null;
    try {
      return generatePixBrCode({
        pixKeyType: transfer.toPixKeyType,
        pixKey: transfer.toPixKey,
        merchantName: transfer.toName,
        merchantCity: transfer.toPixCity || 'BRASIL',
        amount: transfer.amount,
        txid: 'FAMICASH',
        description: `Rateio ${groupName}`,
      });
    } catch {
      return null;
    }
  }, [transfer, groupName]);

  useEffect(() => {
    if (!open || !pixPayload) {
      setQrSvg('');
      return;
    }
    let active = true;
    QRCode.toString(pixPayload, { type: 'svg', margin: 1, width: 176 })
      .then((svg) => {
        if (active) setQrSvg(svg);
      })
      .catch(() => {
        if (active) setQrSvg('');
      });
    return () => {
      active = false;
    };
  }, [open, pixPayload]);

  useEffect(() => {
    if (open && transfer) {
      setNotes(`Acerto Pix: ${transfer.fromName} → ${transfer.toName} (${groupName})`);
      setCopiedPix(false);
      setMirrorToLedger(true);
    }
  }, [open, transfer, groupName]);

  if (!open || !transfer) return null;

  async function handleCopyPix() {
    if (!pixPayload) return;
    try {
      await navigator.clipboard.writeText(pixPayload);
      setCopiedPix(true);
      window.setTimeout(() => setCopiedPix(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  }

  function handleSendWhatsApp() {
    if (!transfer) return;
    const msg = pixPayload
      ? `Olá, ${transfer.fromName}! No rateio do grupo *${groupName}* no FamiCash ficou o acerto de *${formatCurrency(transfer.amount)}* para *${transfer.toName}*.\n\nPix Copia e Cola:\n${pixPayload}`
      : `Olá, ${transfer.fromName}! No rateio do grupo *${groupName}* no FamiCash ficou o acerto de *${formatCurrency(transfer.amount)}* para *${transfer.toName}*.`;
    const url = buildWhatsAppDirectUrl(transfer.fromPhone || '', msg);
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async function handleConfirm() {
    if (!onConfirmPaid || submitting) return;
    setSubmitting(true);
    try {
      await onConfirmPaid({
        pixPayload,
        mirrorToLedger,
        notes: notes.trim() || `Acerto Pix (${groupName})`,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-4 pb-safe space-y-3.5 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold text-slate-900">Acertar Rateio via Pix</h2>
            <p className="text-[11px] text-slate-500 truncate">{groupName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-2 rounded-full bg-slate-100 text-slate-500 hover:text-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10.5px] font-semibold text-emerald-700">Transferência sugerida</p>
            <p className="text-xs font-bold text-slate-900 truncate">
              {transfer.fromName} <span className="text-emerald-600">→</span> {transfer.toName}
            </p>
          </div>
          <span className="text-base font-extrabold text-emerald-700 tabular-nums shrink-0">
            {formatCurrency(transfer.amount)}
          </span>
        </div>

        {hasValidPix && pixPayload ? (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-bold text-slate-700 inline-flex items-center gap-1">
                <QrCode className="w-3.5 h-3.5 text-emerald-600" />
                Chave ({transfer.toPixKeyType ? PIX_KEY_TYPE_LABELS[transfer.toPixKeyType] : 'Pix'})
              </span>
              <span className="font-semibold text-slate-600 truncate max-w-[180px]">
                {formatPixKeyDisplay(transfer.toPixKeyType, transfer.toPixKey)}
              </span>
            </div>

            {qrSvg && (
              <div
                className="mx-auto w-44 h-44 bg-white p-2 rounded-xl border border-slate-200 flex items-center justify-center [&>svg]:w-full [&>svg]:h-full"
                dangerouslySetInnerHTML={{ __html: qrSvg }}
              />
            )}

            <button
              type="button"
              onClick={handleCopyPix}
              className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
            >
              {copiedPix ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedPix ? 'Pix Copia e Cola copiado!' : 'Copiar Pix Copia e Cola'}</span>
            </button>
          </div>
        ) : (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
            <p className="font-bold">Chave Pix não cadastrada por {transfer.toName}</p>
            <p className="text-[11px] text-amber-800">
              Peça para {transfer.toName} informar sua Chave Pix em <strong>Meu Perfil</strong> para gerar automaticamente o QR Code e o Pix Copia e Cola aqui.
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={handleSendWhatsApp}
          className="w-full py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
        >
          <MessageCircle className="w-4 h-4 text-emerald-400" />
          <span>Enviar Cobrança no WhatsApp</span>
        </button>

        {canConfirm && onConfirmPaid && (
          <div className="pt-2 border-t border-slate-100 space-y-2.5">
            <div>
              <label htmlFor="settlement-notes" className="block text-[11px] font-semibold text-slate-600 mb-1">
                Observação do acerto
              </label>
              <input
                id="settlement-notes"
                name="settlementNotes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={100}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <label className="flex items-start gap-2 text-[11px] text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={mirrorToLedger}
                onChange={(e) => setMirrorToLedger(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>
                Registrar acerto no Extrato do grupo (marcado como <strong>Acerto Pix</strong> para não distorcer o Semáforo do mês)
              </span>
            </label>

            <button
              type="button"
              disabled={submitting}
              onClick={handleConfirm}
              className="w-full py-2.5 px-3 rounded-xl bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>Confirmar Pagamento / Marcar como Acertado</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
