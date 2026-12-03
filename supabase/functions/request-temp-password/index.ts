import { createClient } from 'npm:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.16';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function generateTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i++) {
    part1 += chars[bytes[i] % chars.length];
    part2 += chars[bytes[i + 4] % chars.length];
  }
  return `FC-${part1}-${part2}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const rawEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!rawEmail || !rawEmail.includes('@')) {
      return new Response(JSON.stringify({ error: 'Informe um e-mail válido.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: profile } = await admin
      .from('profiles')
      .select('id, email, full_name')
      .ilike('email', rawEmail)
      .maybeSingle();

    if (!profile) {
      return new Response(
        JSON.stringify({
          ok: true,
          message:
            'Se este e-mail estiver cadastrado no FamiCash, você receberá uma senha temporária em instantes.',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const tempPassword = generateTempPassword();

    const { error: updateAuthErr } = await admin.auth.admin.updateUserById(profile.id, {
      password: tempPassword,
      email_confirm: true,
    });
    if (updateAuthErr) throw updateAuthErr;

    const { error: flagErr } = await admin
      .from('profiles')
      .update({ must_change_password: true })
      .eq('id', profile.id);
    if (flagErr) throw flagErr;

    await admin.from('audit_logs').insert({
      user_id: profile.id,
      actor_email: profile.email || rawEmail,
      actor_name: profile.full_name || rawEmail.split('@')[0],
      action: 'password_recovery_requested',
      entity_type: 'auth',
      entity_id: profile.id,
      summary: 'Solicitou recuperação de senha (senha temporária enviada por e-mail)',
      metadata: { via: 'request-temp-password' },
    });

    const smtpHost = Deno.env.get('SMTP_HOST') || 'smtp.hostinger.com';
    const smtpPort = Number(Deno.env.get('SMTP_PORT') || '465');
    const smtpUser = Deno.env.get('SMTP_USER') || 'suporte@lynxems.com.br';
    const smtpPass = Deno.env.get('SMTP_PASS') || '';
    const smtpFrom = Deno.env.get('SMTP_FROM') || `FamiCash <${smtpUser}>`;

    if (!smtpPass) {
      throw new Error('Configuração SMTP_PASS ausente nas Edge Function Secrets.');
    }

    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: { user: smtpUser, pass: smtpPass },
    });

    const displayName = profile.full_name || rawEmail.split('@')[0];
    const appUrl = (Deno.env.get('APP_URL') || 'https://famicash.lynxems.com.br').replace(/\/+$/, '');

    await transporter.sendMail({
      from: smtpFrom,
      to: rawEmail,
      subject: 'FamiCash — Sua senha temporária de acesso',
      text: [
        `Olá, ${displayName}!`,
        '',
        'Recebemos uma solicitação de recuperação de senha para a sua conta no FamiCash.',
        '',
        `Sua senha temporária é: ${tempPassword}`,
        '',
        `Acesse: ${appUrl}`,
        '',
        'Como entrar:',
        '1. Acesse o FamiCash e entre usando seu e-mail e esta senha temporária.',
        '2. Assim que entrar, o aplicativo pedirá automaticamente para você cadastrar sua nova senha definitiva (digitando 2 vezes para confirmar).',
        '',
        'Se você não solicitou esta recuperação, entre no aplicativo e altere sua senha imediatamente.',
      ].join('\n'),
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #0f172a;">
          <h2 style="color: #059669; margin-bottom: 8px;">FamiCash — Recuperação de Senha</h2>
          <p style="font-size: 14px; line-height: 1.5;">Olá, <strong>${displayName}</strong>!</p>
          <p style="font-size: 14px; line-height: 1.5;">
            Recebemos uma solicitação de recuperação de senha para sua conta. Use a senha temporária abaixo para entrar normalmente:
          </p>
          <div style="background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 12px; padding: 16px; text-align: center; margin: 20px 0;">
            <span style="font-size: 12px; color: #065f46; display: block; margin-bottom: 6px;">SENHA TEMPORÁRIA</span>
            <strong style="font-size: 22px; letter-spacing: 2px; font-family: monospace; color: #064e3b;">${tempPassword}</strong>
          </div>
          <p style="text-align: center; margin: 20px 0;">
            <a href="${appUrl}" style="display: inline-block; background: #059669; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 14px; padding: 12px 24px; border-radius: 10px;">
              Acessar FamiCash
            </a>
          </p>
          <p style="font-size: 13px; color: #475569; line-height: 1.5;">
            Ao entrar com esta senha temporária, o aplicativo abrirá automaticamente a tela para você escolher sua nova senha definitiva (confirmando 2 vezes).
          </p>
        </div>
      `,
    });

    return new Response(
      JSON.stringify({
        ok: true,
        message:
          'Enviamos uma senha temporária para o seu e-mail. Use-a para entrar e cadastrar sua nova senha.',
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao processar recuperação de senha.';
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
