import { supabase } from '../lib/supabase';

export async function requestAccountDeletion(params: {
  password: string;
  confirmation: string;
}): Promise<void> {
  if (!supabase) {
    throw new Error('Autenticação Supabase indisponível neste modo.');
  }
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Sessão expirada. Entre novamente para excluir sua conta.');
  }

  const res = await fetch('/api/delete-account.php', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      password: params.password,
      confirmation: params.confirmation,
    }),
  });

  const text = await res.text();
  let payload: { ok?: boolean; error?: string } | null = null;
  try {
    payload = JSON.parse(text) as { ok?: boolean; error?: string };
  } catch {
    throw new Error(
      'A exclusão automatizada de conta (/api/delete-account.php) está disponível no servidor Hostinger.'
    );
  }

  if (!res.ok || payload?.error) {
    throw new Error(payload?.error || 'Não foi possível excluir sua conta no momento.');
  }
}
