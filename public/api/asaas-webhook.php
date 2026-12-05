<?php
declare(strict_types=1);

require_once __DIR__ . '/asaas-common.php';
sendCorsHeaders('POST, OPTIONS', false);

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

function readAsaasWebhookToken(): string
{
    $candidates = [
        $_SERVER['HTTP_ASAAS_ACCESS_TOKEN'] ?? '',
        $_SERVER['REDIRECT_HTTP_ASAAS_ACCESS_TOKEN'] ?? '',
    ];
    if (function_exists('apache_request_headers')) {
        foreach (apache_request_headers() as $k => $v) {
            if (strtolower((string) $k) === 'asaas-access-token') {
                $candidates[] = (string) $v;
            }
        }
    }
    foreach ($candidates as $val) {
        $trimmed = trim((string) $val);
        if ($trimmed !== '') {
            return $trimmed;
        }
    }
    return '';
}

try {
    $config = loadAppConfig();
    $expectedToken = trim((string) ($config['ASAAS_WEBHOOK_TOKEN'] ?? ''));
    $receivedToken = readAsaasWebhookToken();

    if ($expectedToken === '' || $receivedToken === '' || !hash_equals($expectedToken, $receivedToken)) {
        http_response_code(401);
        echo json_encode(['error' => 'Token de webhook Asaas inválido.']);
        exit;
    }

    $rawBody = file_get_contents('php://input');
    $payload = json_decode($rawBody ?: '{}', true);
    if (!is_array($payload)) {
        http_response_code(400);
        echo json_encode(['error' => 'Payload JSON inválido.']);
        exit;
    }

    $eventType = strtoupper(trim((string) ($payload['event'] ?? 'UNKNOWN')));
    $targetGroupName = trim((string) ($config['ASAAS_CUSTOMER_GROUP'] ?? 'famicash')) ?: 'famicash';

    if (is_array($payload['payment'] ?? null)) {
        $result = syncPaymentToFamiCash($config, $payload['payment'], $eventType, [
            'checkCustomerGroup' => true,
            'onlyGroupFilter' => false,
        ]);

        // Garantir vínculo no grupo "famicash" caso o cliente do pagamento pertença ao ecossistema FamiCash
        http_response_code(200);
        echo json_encode(['ok' => true, 'event' => $eventType, 'result' => $result]);
        exit;
    }

    if (is_array($payload['subscription'] ?? null)) {
        $sub = $payload['subscription'];
        $subId = trim((string) ($sub['id'] ?? ''));
        $extRef = trim((string) ($sub['externalReference'] ?? ''));
        $subGroupId = null;
        $subUserId = null;
        if (preg_match('/^famicash_grp:([0-9a-f\-]{36}):/i', $extRef, $m)) {
            $subGroupId = $m[1];
        } elseif (preg_match('/^famicash_sub:([0-9a-f\-]{36}):/i', $extRef, $m)) {
            $subUserId = $m[1];
        }
        if ($eventType === 'SUBSCRIPTION_DELETED' || $eventType === 'SUBSCRIPTION_INACTIVATED') {
            if ($subGroupId !== null) {
                supabaseAdminRequest(
                    $config,
                    'PATCH',
                    '/rest/v1/family_groups?id=eq.' . rawurlencode($subGroupId),
                    ['plan_status' => 'canceled']
                );
            } elseif ($subUserId !== null) {
                supabaseAdminRequest(
                    $config,
                    'PATCH',
                    '/rest/v1/profiles?id=eq.' . rawurlencode($subUserId),
                    ['plan_status' => 'canceled']
                );
            } elseif ($subId !== '') {
                supabaseAdminRequest(
                    $config,
                    'PATCH',
                    '/rest/v1/family_groups?asaas_subscription_id=eq.' . rawurlencode($subId),
                    ['plan_status' => 'canceled']
                );
                supabaseAdminRequest(
                    $config,
                    'PATCH',
                    '/rest/v1/profiles?asaas_subscription_id=eq.' . rawurlencode($subId),
                    ['plan_status' => 'canceled']
                );
            }
        }
    }

    http_response_code(200);
    echo json_encode(['ok' => true, 'event' => $eventType, 'group' => $targetGroupName]);
} catch (Throwable $e) {
    error_log('FamiCash asaas-webhook error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => 'Erro interno ao processar webhook Asaas.']);
}
