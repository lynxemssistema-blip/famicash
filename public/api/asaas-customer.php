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

    if (!checkFileRateLimit('customer:' . $auth['userId'], 20, 900)) {
        http_response_code(429);
        echo json_encode(['error' => 'Muitas solicitações seguidas. Aguarde alguns minutos.']);
        exit;
    }

    $rawBody = file_get_contents('php://input');
    $input = json_decode($rawBody ?: '{}', true);
    if (!is_array($input)) {
        $input = [];
    }

    $fullName = trim((string) ($input['full_name'] ?? $auth['profile']['full_name'] ?? ''));
    $cpfCnpj = trim((string) ($input['cpf_cnpj'] ?? ''));
    $phone = trim((string) ($input['phone'] ?? ''));

    $customerId = ensureAsaasCustomerInGroup(
        $config,
        $auth['userId'],
        $fullName,
        $auth['email'],
        $cpfCnpj,
        $phone
    );

    http_response_code(200);
    echo json_encode([
        'ok' => true,
        'asaasCustomerId' => $customerId,
        'groupName' => (string) ($config['ASAAS_CUSTOMER_GROUP'] ?? 'famicash'),
    ]);
} catch (Throwable $e) {
    error_log('FamiCash asaas-customer error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => 'Não foi possível vincular o cliente ao grupo famicash no Asaas.']);
}
