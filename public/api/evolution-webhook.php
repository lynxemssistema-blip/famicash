<?php
declare(strict_types=1);

/**
 * FamiCash — Webhook silencioso da Evolution API (apenas Opt-Out LGPD "PARAR")
 * NUNCA envia respostas automáticas pelo WhatsApp.
 */
require_once __DIR__ . '/evolution-common.php';
sendCorsHeaders('GET, POST, OPTIONS', true);

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS' || $_SERVER['REQUEST_METHOD'] === 'GET') {
    http_response_code(200);
    echo json_encode(['ok' => true, 'replied' => false]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['error' => 'Método não permitido.']);
    exit;
}

try {
    $config = loadAppConfig();
    $expectedToken = trim((string) ($config['EVOLUTION_CRON_TOKEN'] ?? ''));
    $providedToken = trim((string) ($_GET['token'] ?? $_SERVER['HTTP_X_FAMICASH_WEBHOOK_TOKEN'] ?? ''));

    if ($expectedToken === '' || $providedToken === '' || !hash_equals($expectedToken, $providedToken)) {
        http_response_code(401);
        echo json_encode(['error' => 'Não autorizado.']);
        exit;
    }

    $rawBody = file_get_contents('php://input');
    $payload = json_decode($rawBody ?: '{}', true);
    if (!is_array($payload)) {
        http_response_code(200);
        echo json_encode(['ok' => true, 'action' => 'ignored', 'replied' => false]);
        exit;
    }

    $eventName = strtoupper(str_replace('.', '_', trim((string) ($payload['event'] ?? ''))));
    if ($eventName !== 'MESSAGES_UPSERT') {
        http_response_code(200);
        echo json_encode(['ok' => true, 'action' => 'ignored', 'replied' => false]);
        exit;
    }

    $data = is_array($payload['data'] ?? null) ? $payload['data'] : [];
    $key = is_array($data['key'] ?? null) ? $data['key'] : [];
    if (!empty($key['fromMe'])) {
        http_response_code(200);
        echo json_encode(['ok' => true, 'action' => 'ignored', 'replied' => false]);
        exit;
    }

    $remoteJid = trim((string) ($key['remoteJidAlt'] ?? $key['remoteJid'] ?? ''));
    if (
        $remoteJid === '' ||
        str_ends_with($remoteJid, '@g.us') ||
        $remoteJid === 'status@broadcast'
    ) {
        http_response_code(200);
        echo json_encode(['ok' => true, 'action' => 'ignored', 'replied' => false]);
        exit;
    }

    $msg = is_array($data['message'] ?? null) ? $data['message'] : [];
    $rawText = (string) (
        $msg['conversation']
        ?? ($msg['extendedTextMessage']['text'] ?? null)
        ?? ($msg['buttonsResponseMessage']['selectedDisplayText'] ?? null)
        ?? ($msg['listResponseMessage']['title'] ?? null)
        ?? ($data['text'] ?? '')
    );

    $normalized = preg_replace('/[^\p{L}\p{N}]+/u', '', mb_strtolower(trim($rawText))) ?? '';

    // Somente registra opt-out quando o cliente responder explicitamente "Parar" (ou "Sair")
    if ($normalized !== 'parar' && $normalized !== 'sair') {
        http_response_code(200);
        echo json_encode(['ok' => true, 'action' => 'ignored', 'replied' => false]);
        exit;
    }

    $phone = normalizeWhatsappPhone($remoteJid);
    if ($phone === '') {
        http_response_code(200);
        echo json_encode(['ok' => true, 'action' => 'ignored', 'replied' => false]);
        exit;
    }

    // Cobrir variantes brasileiras com 12 ou 13 dígitos (com e sem o 9 adicional)
    $phoneVariants = [$phone];
    if (str_starts_with($phone, '55')) {
        if (strlen($phone) === 12) {
            $phoneVariants[] = substr($phone, 0, 4) . '9' . substr($phone, 4);
        } elseif (strlen($phone) === 13 && $phone[4] === '9') {
            $phoneVariants[] = substr($phone, 0, 4) . substr($phone, 5);
        }
    }
    $phoneFilter = '(' . implode(',', array_unique($phoneVariants)) . ')';

    supabaseAdminRequest(
        $config,
        'PATCH',
        '/rest/v1/wa_contacts?phone=in.' . rawurlencode($phoneFilter),
        ['opted_out' => true]
    );
    supabaseAdminRequest(
        $config,
        'PATCH',
        '/rest/v1/wa_dispatches?phone=in.' . rawurlencode($phoneFilter) . '&status=in.(queued,sending)',
        ['status' => 'canceled']
    );

    http_response_code(200);
    echo json_encode([
        'ok' => true,
        'action' => 'opt_out_recorded',
        'replied' => false,
    ]);
} catch (Throwable $e) {
    error_log('FamiCash evolution-webhook error: ' . $e->getMessage());
    http_response_code(200);
    echo json_encode(['ok' => true, 'action' => 'ignored', 'replied' => false]);
}
