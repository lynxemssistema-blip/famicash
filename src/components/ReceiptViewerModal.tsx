import { useEffect, useState } from 'react';
import { Download, Loader2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDateBR } from '../lib/format';
import type { TransactionWithRelations } from '../types/database';

interface ReceiptViewerModalProps {
  transaction?: TransactionWithRelations | null;
  imageUrl?: string | null;
  title?: string;
  subtitle?: string;
  onClose: () => void;
}

export function ReceiptViewerModal({
  transaction = null,
  imageUrl = null,
  title,
  subtitle,
  onClose,
}: ReceiptViewerModalProps) {
  const { getReceiptUrl } = useApp();
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(imageUrl);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isOpen = Boolean(transaction || imageUrl);

  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      setResolvedUrl(null);
      setError(null);
      setLoading(false);
      return;
    }

    if (imageUrl) {
      setResolvedUrl(imageUrl);
      setError(null);
      setLoading(false);
      return;
    }

    const receiptPath = transaction?.receipt_path;
    if (!receiptPath) {
      setResolvedUrl(null);
      setError('Este lançamento não possui imagem anexada.');
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);
    getReceiptUrl(receiptPath)
      .then((url) => {
        if (!active) return;
        if (!url) {
          setError('Não foi possível localizar a imagem deste comprovante.');
        } else {
          setResolvedUrl(url);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Erro ao carregar foto do comprovante.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, imageUrl, transaction?.receipt_path, getReceiptUrl]);

  if (!isOpen) return null;

  const displayTitle = title ?? transaction?.description ?? 'Comprovante';
  const displaySubtitle =
    subtitle ??
    (transaction
      ? `${transaction.type === 'income' ? '+' : '-'} ${formatCurrency(transaction.amount)} • ${formatDateBR(transaction.transaction_date)}`
      : '');
  const downloadName = `comprovante-${transaction?.transaction_date || 'famicash'}.jpg`;

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col bg-slate-950/92 backdrop-blur-xs p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Visualizar comprovante"
    >
      {/* Header */}
      <div
        className="w-full max-w-2xl mx-auto flex items-center justify-between gap-3 pb-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <h3 className="text-sm font-bold truncate">{displayTitle}</h3>
          {displaySubtitle && (
            <p className="text-xs text-slate-300 tabular-nums truncate mt-0.5">{displaySubtitle}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar visualizador"
          className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white shrink-0 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Image Container */}
      <div
        className="flex-1 min-h-0 flex items-center justify-center"
        onClick={(e) => e.stopPropagation()}
      >
        {loading ? (
          <div className="flex flex-col items-center gap-2 text-slate-200">
            <Loader2 className="w-8 h-8 animate-spin text-emerald-400" />
            <p className="text-xs font-medium">Carregando comprovante...</p>
          </div>
        ) : error || !resolvedUrl ? (
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-6 text-center max-w-sm space-y-2">
            <p className="text-sm font-semibold text-white">Foto indisponível</p>
            <p className="text-xs text-slate-300">{error || 'Imagem não encontrada.'}</p>
          </div>
        ) : (
          <img
            src={resolvedUrl}
            alt={displayTitle}
            className="max-h-[75vh] max-w-full object-contain rounded-2xl shadow-2xl border border-white/10 bg-slate-900"
          />
        )}
      </div>

      {/* Footer Actions */}
      <div
        className="w-full max-w-2xl mx-auto flex items-center justify-center gap-3 pt-3 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        {resolvedUrl && !loading && !error && (
          <a
            href={resolvedUrl}
            download={downloadName}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-2 transition-colors"
          >
            <Download className="w-4 h-4" />
            <span>Baixar / Abrir</span>
          </a>
        )}
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
        >
          Fechar
        </button>
      </div>
    </div>
  );
}
