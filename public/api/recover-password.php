<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');

$configPath = __DIR__ . '/config.php';
/** @var array<string, mixed> $config */
$config = file_exists($configPath) ? (require $configPath) : [];
$appUrl = rtrim((string) ($config['APP_URL'] ?? 'https://famicash.lynxems.com.br'), '/');

$allowedOrigins = array_values(array_filter([
    $appUrl,
    'http://localhost:5173',
    'http://127.0.0.1:5173',
]));
$origin = trim((string) ($_SERVER['HTTP_ORIGIN'] ?? ''));
if ($origin !== '' && in_array($origin, $allowedOrigins, true)) {
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Vary: Origin');
}
header('Access-Control-Allow-Headers: Content-Type');
header('Access-Control-Allow-Methods: POST, OPTIONS');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    echo json_encode(['ok' => true]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['error' => 'Método não permitido.']);
    exit;
}

if (!file_exists($configPath)) {
    http_response_code(500);
    echo json_encode(['error' => 'Arquivo api/config.php não configurado no servidor.']);
    exit;
}

function checkRateLimit(string $bucketKey, int $maxHits, int $windowSeconds): bool
{
    $dir = rtrim(sys_get_temp_dir(), '/\\');
    $path = $dir . DIRECTORY_SEPARATOR . 'famicash_rl_' . sha1($bucketKey) . '.json';
    $now = time();
    $fp = @fopen($path, 'c+');
    if (!$fp) {
        return true;
    }
    $allowed = true;
    if (flock($fp, LOCK_EX)) {
        rewind($fp);
        $raw = stream_get_contents($fp);
        $hits = json_decode($raw ?: '[]', true);
        if (!is_array($hits)) {
            $hits = [];
        }
        $cutoff = $now - $windowSeconds;
        $hits = array_values(array_filter($hits, static fn($t) => is_int($t) && $t > $cutoff));
        if (count($hits) >= $maxHits) {
            $allowed = false;
        } else {
            $hits[] = $now;
            ftruncate($fp, 0);
            rewind($fp);
            fwrite($fp, json_encode($hits));
        }
        flock($fp, LOCK_UN);
    }
    fclose($fp);
    return $allowed;
}

$rawBody = file_get_contents('php://input');
$data = json_decode($rawBody ?: '{}', true);
$email = is_array($data) && isset($data['email']) ? strtolower(trim((string) $data['email'])) : '';

if ($email === '' || preg_match('/[\r\n]/', $email) || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    echo json_encode(['error' => 'Informe um e-mail válido.']);
    exit;
}

$clientIp = trim((string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown'));
if (
    !checkRateLimit('recover_email:' . $email, 3, 900) ||
    !checkRateLimit('recover_ip:' . $clientIp, 10, 900)
) {
    http_response_code(429);
    echo json_encode(['error' => 'Muitas solicitações seguidas. Aguarde alguns minutos e tente novamente.']);
    exit;
}

function generateTempPassword(): string
{
    $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    $maxIdx = strlen($chars) - 1;
    $p1 = '';
    $p2 = '';
    for ($i = 0; $i < 4; $i++) {
        $p1 .= $chars[random_int(0, $maxIdx)];
        $p2 .= $chars[random_int(0, $maxIdx)];
    }
    return "FC-{$p1}-{$p2}";
}

function supabaseRequest(string $method, string $url, string $secretKey, ?array $payload = null): array
{
    $ch = curl_init($url);
    $headers = [
        'apikey: ' . $secretKey,
        'Authorization: Bearer ' . $secretKey,
        'Content-Type: application/json',
    ];
    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
    curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 20);
    if ($payload !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($payload, JSON_UNESCAPED_UNICODE));
    }
    $body = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);

    if ($body === false) {
        throw new RuntimeException('Falha na comunicação com o servidor: ' . $err);
    }

    $decoded = json_decode($body, true);
    return ['status' => $status, 'body' => $decoded, 'raw' => $body];
}

function smtpReadResponse($socket): string
{
    $resp = '';
    while (($line = fgets($socket, 515)) !== false) {
        $resp .= $line;
        if (strlen($line) < 4 || $line[3] === ' ') {
            break;
        }
    }
    return $resp;
}

function smtpExpect($socket, array $expectedCodes, string $step): void
{
    $resp = smtpReadResponse($socket);
    $code = (int) substr($resp, 0, 3);
    if (!in_array($code, $expectedCodes, true)) {
        throw new RuntimeException("Erro SMTP ({$step}): {$resp}");
    }
}

function sendViaHostingerSmtp(
    array $config,
    string $toEmail,
    string $subject,
    string $htmlBody,
    string $textBody
): void {
    $host = (string) ($config['SMTP_HOST'] ?? 'smtp.hostinger.com');
    $port = (int) ($config['SMTP_PORT'] ?? 465);
    $user = (string) ($config['SMTP_USER'] ?? '');
    $pass = (string) ($config['SMTP_PASS'] ?? '');
    $fromEmail = (string) ($config['SMTP_FROM_EMAIL'] ?? $user);
    $fromName = (string) ($config['SMTP_FROM_NAME'] ?? 'FamiCash');

    $transport = $port === 465 ? "ssl://{$host}:{$port}" : "tcp://{$host}:{$port}";
    $socket = @stream_socket_client($transport, $errno, $errstr, 20);
    if (!$socket) {
        throw new RuntimeException("Não foi possível conectar ao servidor de e-mail: {$errstr} ({$errno})");
    }

    stream_set_timeout($socket, 20);
    try {
        smtpExpect($socket, [220], 'banner');

        $appHost = parse_url((string) ($config['APP_URL'] ?? 'https://famicash.lynxems.com.br'), PHP_URL_HOST);
        $serverHost = (is_string($appHost) && $appHost !== '') ? $appHost : 'famicash.lynxems.com.br';
        fwrite($socket, "EHLO {$serverHost}\r\n");
        smtpExpect($socket, [250], 'EHLO');

        if ($port !== 465) {
            fwrite($socket, "STARTTLS\r\n");
            smtpExpect($socket, [220], 'STARTTLS');
            stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLS_CLIENT);
            fwrite($socket, "EHLO {$serverHost}\r\n");
            smtpExpect($socket, [250], 'EHLO TLS');
        }

        fwrite($socket, "AUTH LOGIN\r\n");
        smtpExpect($socket, [334], 'AUTH LOGIN');
        fwrite($socket, base64_encode($user) . "\r\n");
        smtpExpect($socket, [334], 'SMTP USER');
        fwrite($socket, base64_encode($pass) . "\r\n");
        smtpExpect($socket, [235], 'SMTP PASS');

        fwrite($socket, "MAIL FROM:<{$fromEmail}>\r\n");
        smtpExpect($socket, [250], 'MAIL FROM');
        fwrite($socket, "RCPT TO:<{$toEmail}>\r\n");
        smtpExpect($socket, [250, 251], 'RCPT TO');
        fwrite($socket, "DATA\r\n");
        smtpExpect($socket, [354], 'DATA');

        $boundary = 'b_' . bin2hex(random_bytes(12));
        $encodedSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
        $encodedFromName = '=?UTF-8?B?' . base64_encode($fromName) . '?=';
        $dateHeader = gmdate('D, d M Y H:i:s +0000');

        $message = implode("\r\n", [
            "Date: {$dateHeader}",
            "From: {$encodedFromName} <{$fromEmail}>",
            "To: <{$toEmail}>",
            "Subject: {$encodedSubject}",
            'MIME-Version: 1.0',
            "Content-Type: multipart/alternative; boundary=\"{$boundary}\"",
            '',
            "--{$boundary}",
            'Content-Type: text/plain; charset=UTF-8',
            'Content-Transfer-Encoding: base64',
            '',
            chunk_split(base64_encode($textBody)),
            "--{$boundary}",
            'Content-Type: text/html; charset=UTF-8',
            'Content-Transfer-Encoding: base64',
            '',
            chunk_split(base64_encode($htmlBody)),
            "--{$boundary}--",
            '.',
            '',
        ]);

        fwrite($socket, $message);
        smtpExpect($socket, [250], 'SEND DATA');
        fwrite($socket, "QUIT\r\n");
    } finally {
        fclose($socket);
    }
}

try {
    $supabaseUrl = rtrim((string) ($config['SUPABASE_URL'] ?? ''), '/');
    $secretKey = (string) ($config['SUPABASE_SECRET_KEY'] ?? '');
    $appUrl = rtrim((string) ($config['APP_URL'] ?? 'https://famicash.lynxems.com.br'), '/');

    if ($supabaseUrl === '' || $secretKey === '') {
        throw new RuntimeException('Credenciais do projeto não configuradas em config.php.');
    }

    $escapedEmail = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $email);
    $lookupUrl = $supabaseUrl . '/rest/v1/profiles?email=ilike.' . rawurlencode($escapedEmail) . '&select=id,email,full_name&limit=5';
    $lookup = supabaseRequest('GET', $lookupUrl, $secretKey);

    if ($lookup['status'] >= 400) {
        throw new RuntimeException('Erro ao consultar cadastro do usuário.');
    }

    $candidates = is_array($lookup['body']) ? $lookup['body'] : [];
    $profile = null;
    foreach ($candidates as $cand) {
        if (is_array($cand) && strtolower(trim((string) ($cand['email'] ?? ''))) === $email) {
            $profile = $cand;
            break;
        }
    }

    if ($profile === null) {
        http_response_code(200);
        echo json_encode([
            'ok' => true,
            'message' => 'Se este e-mail estiver cadastrado no FamiCash, enviamos uma senha temporária em instantes. Use-a para entrar e cadastrar sua nova senha.',
        ]);
        exit;
    }
    $userId = (string) $profile['id'];
    $rawDisplay = str_replace(["\r", "\n"], ' ', trim((string) ($profile['full_name'] ?? '')));
    $displayName = $rawDisplay !== '' ? mb_substr($rawDisplay, 0, 80) : explode('@', $email)[0];
    $tempPassword = generateTempPassword();

    $authUpdate = supabaseRequest(
        'PUT',
        $supabaseUrl . '/auth/v1/admin/users/' . rawurlencode($userId),
        $secretKey,
        ['password' => $tempPassword, 'email_confirm' => true]
    );
    if ($authUpdate['status'] >= 400) {
        throw new RuntimeException('Não foi possível definir a senha temporária.');
    }

    $flagUpdate = supabaseRequest(
        'PATCH',
        $supabaseUrl . '/rest/v1/profiles?id=eq.' . rawurlencode($userId),
        $secretKey,
        ['must_change_password' => true]
    );
    if ($flagUpdate['status'] >= 400) {
        throw new RuntimeException('Não foi possível atualizar status da senha temporária.');
    }

    supabaseRequest(
        'POST',
        $supabaseUrl . '/rest/v1/audit_logs',
        $secretKey,
        [
            'user_id' => $userId,
            'actor_email' => (string) ($profile['email'] ?? $email),
            'actor_name' => $displayName,
            'action' => 'password_recovery_requested',
            'entity_type' => 'auth',
            'entity_id' => $userId,
            'summary' => 'Solicitou recuperação de senha (senha temporária enviada pelo app via e-mail)',
            'metadata' => ['via' => 'app-hostinger-php'],
        ]
    );

    $textBody = implode("\n", [
        "Olá, {$displayName}!",
        '',
        'Recebemos uma solicitação de recuperação de senha para a sua conta no FamiCash.',
        '',
        "Sua senha temporária é: {$tempPassword}",
        '',
        "Acesse: {$appUrl}",
        '',
        'Como entrar:',
        '1. Entre no FamiCash com seu e-mail e esta senha temporária.',
        '2. Assim que entrar, o aplicativo abrirá a tela para você cadastrar sua nova senha definitiva (digitando 2 vezes para confirmar).',
    ]);

    $safeName = htmlspecialchars($displayName, ENT_QUOTES, 'UTF-8');
    $safeTemp = htmlspecialchars($tempPassword, ENT_QUOTES, 'UTF-8');
    $safeUrl = htmlspecialchars($appUrl, ENT_QUOTES, 'UTF-8');

    $htmlBody = <<<HTML
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0f172a;">
  <h2 style="color:#059669;margin-bottom:8px;">FamiCash — Recuperação de Senha</h2>
  <p style="font-size:14px;line-height:1.5;">Olá, <strong>{$safeName}</strong>!</p>
  <p style="font-size:14px;line-height:1.5;">
    Recebemos uma solicitação de recuperação de senha para sua conta. Use a senha temporária abaixo para entrar normalmente:
  </p>
  <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:16px;text-align:center;margin:20px 0;">
    <span style="font-size:12px;color:#065f46;display:block;margin-bottom:6px;">SENHA TEMPORÁRIA</span>
    <strong style="font-size:22px;letter-spacing:2px;font-family:monospace;color:#064e3b;">{$safeTemp}</strong>
  </div>
  <p style="text-align:center;margin:20px 0;">
    <a href="{$safeUrl}" style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 24px;border-radius:10px;">
      Acessar FamiCash
    </a>
  </p>
  <p style="font-size:13px;color:#475569;line-height:1.5;">
    Ao entrar com esta senha temporária, o aplicativo abrirá automaticamente a tela para você escolher sua nova senha definitiva (confirmando 2 vezes).
  </p>
</div>
HTML;

    sendViaHostingerSmtp($config, $email, 'FamiCash — Sua senha temporária de acesso', $htmlBody, $textBody);

    http_response_code(200);
    echo json_encode([
        'ok' => true,
        'message' => 'Se este e-mail estiver cadastrado no FamiCash, enviamos uma senha temporária em instantes. Use-a para entrar e cadastrar sua nova senha.',
    ]);
} catch (Throwable $e) {
    error_log('FamiCash recover-password error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => 'Não foi possível concluir a recuperação de senha no momento. Tente novamente em instantes.']);
}
