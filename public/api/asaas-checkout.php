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

    if (!checkFileRateLimit('checkout:' . $auth['userId'], 15, 900)) {
        http_response_code(429);
        echo json_encode(['error' => 'Muitas tentativas de assinatura seguidas. Aguarde alguns minutos.']);
        exit;
    }

    $rawBody = file_get_contents('php://input');
    $input = json_decode($rawBody ?: '{}', true);
    if (!is_array($input)) {
        http_response_code(400);
        echo json_encode(['error' => 'Dados da assinatura inválidos.']);
        exit;
    }

    $plan = (string) ($input['plan'] ?? 'pro_monthly');
    $groupId = trim((string) ($input['groupId'] ?? ''));
    $billingType = strtoupper(trim((string) ($input['billingType'] ?? 'PIX')));
    $cpfCnpj = cleanCpfCnpj((string) ($input['cpfCnpj'] ?? ''));
    $phone = cleanCpfCnpj((string) ($input['phone'] ?? ''));

    $plans = getAsaasPlanCatalog();

    if (!isset($plans[$plan])) {
        http_response_code(400);
        echo json_encode(['error' => 'Plano selecionado inválido.']);
        exit;
    }

    if (!in_array($billingType, ['PIX', 'CREDIT_CARD'], true)) {
        http_response_code(400);
        echo json_encode(['error' => 'Forma de pagamento inválida. Escolha Pix ou Cartão de Crédito.']);
        exit;
    }

    if (strlen($cpfCnpj) !== 11 && strlen($cpfCnpj) !== 14) {
        http_response_code(400);
        echo json_encode(['error' => 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido para emissão da cobrança.']);
        exit;
    }

    $selectedPlan = $plans[$plan];
    $isGroupPlan = ($selectedPlan['scope'] ?? 'personal') === 'group';
    $groupRow = null;

    if ($isGroupPlan) {
        if (!preg_match('/^[0-9a-f\-]{36}$/i', $groupId)) {
            http_response_code(400);
            echo json_encode(['error' => 'Selecione um grupo válido para assinar este pacote.']);
            exit;
        }
        $grpRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/family_groups?id=eq.' . rawurlencode($groupId) . '&select=id,name,owner_id,space_kind,plan_tier,plan_status,plan_expires_at&limit=1'
        );
        $groupRow = is_array($grpRes['body'][0] ?? null) ? $grpRes['body'][0] : null;
        if (!$groupRow || (($groupRow['space_kind'] ?? 'group') !== 'group')) {
            http_response_code(404);
            echo json_encode(['error' => 'Grupo compartilhado não encontrado.']);
            exit;
        }
        $isSuperAdminUser = !empty($auth['profile']['is_super_admin']);
        if (!$isSuperAdminUser && (string) ($groupRow['owner_id'] ?? '') !== $auth['userId']) {
            $memRes = supabaseAdminRequest(
                $config,
                'GET',
                '/rest/v1/family_members?group_id=eq.' . rawurlencode($groupId) . '&user_id=eq.' . rawurlencode($auth['userId']) . '&select=id&limit=1'
            );
            if (empty($memRes['body'][0])) {
                http_response_code(403);
                echo json_encode(['error' => 'Você não participa deste grupo.']);
                exit;
            }
        }
    }

    $fullName = trim((string) ($auth['profile']['full_name'] ?? '')) ?: 'Assinante FamiCash';

    // 1. Criar ou atualizar cliente SEMPRE no grupo "famicash"
    $customerId = ensureAsaasCustomerInGroup(
        $config,
        $auth['userId'],
        $fullName,
        $auth['email'],
        $cpfCnpj,
        $phone
    );

    $isOneTimeEvent = ($selectedPlan['billingMode'] ?? 'SUBSCRIPTION') === 'ONE_TIME';
    $subscriptionId = '';
    $firstPayment = null;

    if ($isOneTimeEvent && $isGroupPlan && $groupRow) {
        // 2a. Cobrança avulsa única para Passe de Evento (sem assinatura recorrente)
        $externalReference = 'famicash_evt:' . $groupId . ':' . $auth['userId'] . ':' . $plan;
        $payDescription = mb_substr($selectedPlan['description'] . ' • ' . trim((string) $groupRow['name']), 0, 90);
        $payRes = asaasRequest($config, 'POST', '/payments', [
            'customer' => $customerId,
            'billingType' => $billingType,
            'value' => $selectedPlan['value'],
            'dueDate' => date('Y-m-d'),
            'description' => $payDescription,
            'externalReference' => $externalReference,
        ]);

        if ($payRes['status'] >= 400 || !is_array($payRes['body']) || empty($payRes['body']['id'])) {
            $msg = extractAsaasErrorMessage($payRes, 'Não foi possível gerar a cobrança do Passe Evento no Asaas.');
            http_response_code(400);
            echo json_encode(['error' => $msg]);
            exit;
        }
        $firstPayment = $payRes['body'];
        supabaseAdminRequest(
            $config,
            'PATCH',
            '/rest/v1/profiles?id=eq.' . rawurlencode($auth['userId']),
            ['asaas_customer_id' => $customerId]
        );
    } else {
        // 2b. Criar assinatura recorrente no Asaas
        $externalReference = $isGroupPlan
            ? ('famicash_grp:' . $groupId . ':' . $auth['userId'] . ':' . $plan)
            : ('famicash_sub:' . $auth['userId'] . ':' . $plan);

        $subDescription = $isGroupPlan && $groupRow
            ? mb_substr($selectedPlan['description'] . ' • ' . trim((string) $groupRow['name']), 0, 90)
            : $selectedPlan['description'];

        $subRes = asaasRequest($config, 'POST', '/subscriptions', [
            'customer' => $customerId,
            'billingType' => $billingType,
            'value' => $selectedPlan['value'],
            'nextDueDate' => date('Y-m-d'),
            'cycle' => $selectedPlan['cycle'],
            'description' => $subDescription,
            'externalReference' => $externalReference,
        ]);

        if ($subRes['status'] >= 400 || !is_array($subRes['body']) || empty($subRes['body']['id'])) {
            $msg = extractAsaasErrorMessage($subRes, 'Não foi possível criar a assinatura no Asaas.');
            http_response_code(400);
            echo json_encode(['error' => $msg]);
            exit;
        }

        $subscriptionId = (string) $subRes['body']['id'];

        if ($isGroupPlan && $groupRow) {
            $grpPatch = ['asaas_subscription_id' => $subscriptionId];
            $hasActivePaid = (($groupRow['plan_tier'] ?? 'free') !== 'free')
                && (($groupRow['plan_status'] ?? 'active') === 'active')
                && (empty($groupRow['plan_expires_at']) || strtotime((string) $groupRow['plan_expires_at']) > time());
            if (!$hasActivePaid) {
                $grpPatch['plan_status'] = 'pending';
            }
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/family_groups?id=eq.' . rawurlencode($groupId),
                $grpPatch
            );
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/profiles?id=eq.' . rawurlencode($auth['userId']),
                ['asaas_customer_id' => $customerId]
            );
        } else {
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/profiles?id=eq.' . rawurlencode($auth['userId']),
                [
                    'asaas_customer_id' => $customerId,
                    'asaas_subscription_id' => $subscriptionId,
                    'plan_status' => 'pending',
                ]
            );
        }

        // 3. Buscar primeira cobrança gerada pela assinatura
        $paymentsRes = asaasRequest(
            $config,
            'GET',
            '/subscriptions/' . rawurlencode($subscriptionId) . '/payments?limit=1'
        );
        $firstPayment = is_array($paymentsRes['body']['data'][0] ?? null)
            ? $paymentsRes['body']['data'][0]
            : null;
    }

    $paymentId = $firstPayment ? (string) ($firstPayment['id'] ?? '') : '';
    $invoiceUrl = $firstPayment ? (string) ($firstPayment['invoiceUrl'] ?? '') : '';
    $pixQrCode = null;

    if ($paymentId !== '' && $billingType === 'PIX') {
        $qrRes = asaasRequest($config, 'GET', '/payments/' . rawurlencode($paymentId) . '/pixQrCode');
        if ($qrRes['status'] === 200 && is_array($qrRes['body']) && !empty($qrRes['body']['payload'])) {
            $pixQrCode = [
                'encodedImage' => (string) ($qrRes['body']['encodedImage'] ?? ''),
                'payload' => (string) $qrRes['body']['payload'],
                'expirationDate' => (string) ($qrRes['body']['expirationDate'] ?? ''),
            ];
        }
    }

    if ($firstPayment !== null) {
        syncPaymentToFamiCash($config, $firstPayment, 'PAYMENT_CREATED');
    }

    http_response_code(200);
    echo json_encode([
        'ok' => true,
        'subscriptionId' => $subscriptionId,
        'paymentId' => $paymentId,
        'plan' => $plan,
        'groupId' => $isGroupPlan ? $groupId : null,
        'value' => $selectedPlan['value'],
        'billingType' => $billingType,
        'invoiceUrl' => $invoiceUrl,
        'pixQrCode' => $pixQrCode,
    ]);
} catch (Throwable $e) {
    error_log('FamiCash asaas-checkout error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => 'Erro ao iniciar pagamento no Asaas. Verifique seus dados e tente novamente.']);
}
