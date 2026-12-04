<?php
declare(strict_types=1);

require_once __DIR__ . '/asaas-common.php';
sendCorsHeaders('POST, OPTIONS', true);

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

try {
    $config = loadAppConfig();
    $auth = authenticateJwtUser($config);
    $rawBody = file_get_contents('php://input');
    $input = json_decode($rawBody ?: '{}', true);
    if (!is_array($input)) {
        $input = [];
    }

    $action = (string) ($input['action'] ?? 'status');
    $subId = trim((string) ($auth['profile']['asaas_subscription_id'] ?? ''));

    if ($action === 'cancel') {
        if ($subId === '') {
            http_response_code(400);
            echo json_encode(['error' => 'Nenhuma assinatura Asaas ativa foi encontrada.']);
            exit;
        }
        $del = asaasRequest($config, 'DELETE', '/subscriptions/' . rawurlencode($subId));
        if ($del['status'] >= 400 && $del['status'] !== 404) {
            throw new RuntimeException(extractAsaasErrorMessage($del, 'Não foi possível cancelar a assinatura.'));
        }
        supabaseAdminRequest(
            $config,
            'PATCH',
            '/rest/v1/profiles?id=eq.' . rawurlencode($auth['userId']),
            ['plan_status' => 'canceled']
        );
        http_response_code(200);
        echo json_encode(['ok' => true, 'plan_status' => 'canceled']);
        exit;
    }

    // action === 'status': verifica cobranças recentes da assinatura diretamente no Asaas
    $latestPayment = null;
    if ($subId !== '') {
        $payRes = asaasRequest($config, 'GET', '/subscriptions/' . rawurlencode($subId) . '/payments?limit=5');
        if ($payRes['status'] === 200 && is_array($payRes['body']['data'] ?? null) && count($payRes['body']['data']) > 0) {
            foreach ($payRes['body']['data'] as $cand) {
                if (is_array($cand)) {
                    syncPaymentToFamiCash($config, $cand, 'PAYMENT_STATUS_CHECK');
                    if ($latestPayment === null) {
                        $latestPayment = $cand;
                    }
                    $st = strtoupper((string) ($cand['status'] ?? ''));
                    if (in_array($st, ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'], true)) {
                        $latestPayment = $cand;
                        break;
                    }
                }
            }
        }
    }

    $freshProfRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/profiles?id=eq.' . rawurlencode($auth['userId']) . '&select=plan_tier,plan_status,plan_expires_at,asaas_customer_id,asaas_subscription_id&limit=1'
    );
    $freshProfile = is_array($freshProfRes['body'][0] ?? null) ? $freshProfRes['body'][0] : [];

    http_response_code(200);
    echo json_encode([
        'ok' => true,
        'profile' => $freshProfile,
        'latestPaymentStatus' => $latestPayment['status'] ?? null,
        'invoiceUrl' => $latestPayment['invoiceUrl'] ?? null,
    ]);
} catch (Throwable $e) {
    error_log('FamiCash asaas-subscription error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => 'Não foi possível consultar a assinatura no Asaas no momento.']);
}
