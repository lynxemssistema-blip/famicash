<?php
declare(strict_types=1);

/**
 * FamiCash — Webhook Oficial Evolution API
 * 1. Opt-out LGPD silencioso ("PARAR" / "SAIR") para campanhas
 * 2. Assistente FamiCash (áudio, texto, foto e comandos) SOMENTE para usuários vinculados/OTP válido
 *    NUNCA envia respostas automáticas para contatos desconhecidos/não vinculados.
 */
require_once __DIR__ . '/whatsapp-ai-common.php';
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

    // 1. Opt-out LGPD silencioso para campanhas
    if ($normalized === 'parar' || $normalized === 'sair') {
        $phone = normalizeWhatsappPhone($remoteJid);
        if ($phone !== '') {
            $phoneVariants = buildBrPhoneVariants($phone);
            $phoneFilter = '(' . implode(',', $phoneVariants) . ')';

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
            // Se também for usuário vinculado do Assistente, desabilitar alertas proativos silenciosamente
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/whatsapp_links?phone_e164=in.' . rawurlencode($phoneFilter),
                [
                    'alert_due_bills' => false,
                    'alert_thermometer' => false,
                    'alert_group_splits' => false,
                    'alert_weekly_summary' => false,
                    'updated_at' => gmdate('Y-m-d\TH:i:s\Z'),
                ]
            );
        }

        http_response_code(200);
        echo json_encode([
            'ok' => true,
            'action' => 'opt_out_recorded',
            'replied' => false,
        ]);
        exit;
    }

    // 2. Assistente FamiCash (VINCULAR OTP ou usuário já verificado — silêncio absoluto caso não vinculado)
    $assistantResult = executeWhatsAppAssistantMessage($config, $payload);
    http_response_code(200);
    echo json_encode($assistantResult);
} catch (Throwable $e) {
    error_log('FamiCash evolution-webhook error: ' . $e->getMessage());
    http_response_code(200);
    echo json_encode(['ok' => true, 'action' => 'ignored', 'replied' => false]);
}
