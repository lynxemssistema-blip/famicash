import { useState, type FormEvent } from 'react';
import { CheckCircle2, KeyRound, Lock, LogOut } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function ForcePasswordChangeScreen() {
  const { profile, completePasswordChange, signOut, showToast } = useApp();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (newPassword.length < 6) {
      setErrorMsg('A nova senha deve ter no mínimo 6 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('As duas senhas digitadas não conferem.');
      return;
    }

    setSubmitting(true);
    try {
      await completePasswordChange(newPassword);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível salvar a nova senha.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-950 via-emerald-900 to-slate-900 flex flex-col justify-center px-4 py-8">
      <div className="w-full max-w-md mx-auto bg-white rounded-3xl shadow-2xl p-6 space-y-5">
        <div className="text-center space-y-2">
          <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700">
            <KeyRound className="w-6 h-6" />
          </span>
          <h1 className="text-xl font-extrabold text-slate-900">Defina sua nova senha</h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            Você entrou usando uma senha temporária ({profile?.email}). Para sua segurança,
            cadastre agora uma nova senha definitiva digitando-a 2 vezes abaixo.
          </p>
        </div>

        {errorMsg && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium rounded-xl px-3.5 py-2.5">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nova senha</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Confirmar nova senha
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Digite a nova senha novamente"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2 transition-all"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{submitting ? 'Salvando...' : 'Salvar nova senha e entrar'}</span>
          </button>
        </form>

        <button
          type="button"
          onClick={signOut}
          className="w-full py-2.5 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-700 inline-flex items-center justify-center gap-1.5"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sair da conta</span>
        </button>
      </div>
    </div>
  );
}
