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

    if (!checkFileRateLimit('sub_status:' . $auth['userId'], 30, 900)) {
        http_response_code(429);
        echo json_encode(['error' => 'Muitas consultas seguidas. Aguarde alguns minutos.']);
        exit;
    }

    $rawBody = file_get_contents('php://input');
    $input = json_decode($rawBody ?: '{}', true);
    if (!is_array($input)) {
        $input = [];
    }

    $action = (string) ($input['action'] ?? 'status');
    $groupId = trim((string) ($input['groupId'] ?? ''));

    if ($groupId !== '') {
        if (!preg_match('/^[0-9a-f\-]{36}$/i', $groupId)) {
            http_response_code(400);
            echo json_encode(['error' => 'Grupo inválido.']);
            exit;
        }
        $grpRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/family_groups?id=eq.' . rawurlencode($groupId) . '&select=id,name,owner_id,space_kind,plan_tier,plan_status,plan_expires_at,max_members,asaas_subscription_id&limit=1'
        );
        $groupRow = is_array($grpRes['body'][0] ?? null) ? $grpRes['body'][0] : null;
        if (!$groupRow || (($groupRow['space_kind'] ?? 'group') !== 'group')) {
            http_response_code(404);
            echo json_encode(['error' => 'Grupo não encontrado.']);
            exit;
        }

        $isSuperAdminUser = !empty($auth['profile']['is_super_admin']);
        $memRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/family_members?group_id=eq.' . rawurlencode($groupId) . '&user_id=eq.' . rawurlencode($auth['userId']) . '&select=id,role&limit=1'
        );
        $memberRow = is_array($memRes['body'][0] ?? null) ? $memRes['body'][0] : null;
        $isMember = $isSuperAdminUser || (string) ($groupRow['owner_id'] ?? '') === $auth['userId'] || $memberRow !== null;
        if (!$isMember) {
            http_response_code(403);
            echo json_encode(['error' => 'Você não participa deste grupo.']);
            exit;
        }

        $groupSubId = trim((string) ($groupRow['asaas_subscription_id'] ?? ''));

        if ($action === 'cancel') {
            $isAdmin = $isSuperAdminUser
                || (string) ($groupRow['owner_id'] ?? '') === $auth['userId']
                || (($memberRow['role'] ?? '') === 'admin');
            if (!$isAdmin) {
                http_response_code(403);
                echo json_encode(['error' => 'Apenas o administrador do grupo pode cancelar a assinatura do pacote.']);
                exit;
            }
            if ($groupSubId === '') {
                http_response_code(400);
                echo json_encode(['error' => 'Nenhuma assinatura Asaas ativa foi encontrada para este grupo.']);
                exit;
            }
            $del = asaasRequest($config, 'DELETE', '/subscriptions/' . rawurlencode($groupSubId));
            if ($del['status'] >= 400 && $del['status'] !== 404) {
                throw new RuntimeException(extractAsaasErrorMessage($del, 'Não foi possível cancelar a assinatura do grupo.'));
            }
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/family_groups?id=eq.' . rawurlencode($groupId),
                ['plan_status' => 'canceled']
            );
            http_response_code(200);
            echo json_encode(['ok' => true, 'plan_status' => 'canceled', 'groupId' => $groupId]);
            exit;
        }

        $latestPayment = null;
        if ($groupSubId !== '') {
            $payRes = asaasRequest($config, 'GET', '/subscriptions/' . rawurlencode($groupSubId) . '/payments?limit=5');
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

        // Também verificar cobranças avulsas do grupo (Passe de Evento 30 dias) quando ainda não pago
        $latestSt = strtoupper((string) ($latestPayment['status'] ?? ''));
        if (!in_array($latestSt, ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'], true)) {
            $localPayRes = supabaseAdminRequest(
                $config,
                'GET',
                '/rest/v1/asaas_payments?group_id=eq.' . rawurlencode($groupId)
                    . '&select=asaas_payment_id&order=created_at.desc&limit=3'
            );
            if (is_array($localPayRes['body'])) {
                foreach ($localPayRes['body'] as $lp) {
                    $pid = trim((string) ($lp['asaas_payment_id'] ?? ''));
                    if ($pid === '') continue;
                    $pCheck = asaasRequest($config, 'GET', '/payments/' . rawurlencode($pid));
                    if ($pCheck['status'] === 200 && is_array($pCheck['body'])) {
                        syncPaymentToFamiCash($config, $pCheck['body'], 'PAYMENT_STATUS_CHECK');
                        $candSt = strtoupper((string) ($pCheck['body']['status'] ?? ''));
                        if ($latestPayment === null || in_array($candSt, ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'], true)) {
                            $latestPayment = $pCheck['body'];
                        }
                        if (in_array($candSt, ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'], true)) {
                            break;
                        }
                    }
                }
            }
        }

        $freshGrpRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/family_groups?id=eq.' . rawurlencode($groupId) . '&select=id,name,plan_tier,plan_status,plan_expires_at,max_members,asaas_subscription_id&limit=1'
        );
        $freshGroup = is_array($freshGrpRes['body'][0] ?? null) ? $freshGrpRes['body'][0] : [];

        http_response_code(200);
        echo json_encode([
            'ok' => true,
            'group' => $freshGroup,
            'latestPaymentStatus' => $latestPayment['status'] ?? null,
            'invoiceUrl' => $latestPayment['invoiceUrl'] ?? null,
        ]);
        exit;
    }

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
