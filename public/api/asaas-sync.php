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

    if (empty($auth['profile']['is_super_admin'])) {
        http_response_code(403);
        echo json_encode(['error' => 'Apenas o Super Admin pode executar sincronização manual com o Asaas.']);
        exit;
    }

    $rawBody = file_get_contents('php://input');
    $input = json_decode($rawBody ?: '{}', true);
    if (!is_array($input)) {
        $input = [];
    }

    $onlyFamicashGroup = isset($input['onlyFamicashGroup']) ? (bool) $input['onlyFamicashGroup'] : true;
    $targetGroupId = isset($input['targetGroupId']) && trim((string) $input['targetGroupId']) !== ''
        ? trim((string) $input['targetGroupId'])
        : null;

    // 1. Consultar saldo atual no Asaas
    $balRes = asaasRequest($config, 'GET', '/finance/balance');
    $balance = $balRes['status'] === 200 && is_array($balRes['body'])
        ? round((float) ($balRes['body']['balance'] ?? 0), 2)
        : null;

    // 2. Buscar últimos recebimentos confirmados/recebidos
    $payments = [];
    foreach (['RECEIVED', 'CONFIRMED'] as $st) {
        $listRes = asaasRequest($config, 'GET', '/payments?status=' . $st . '&limit=50');
        if ($listRes['status'] === 200 && is_array($listRes['body']['data'] ?? null)) {
            foreach ($listRes['body']['data'] as $p) {
                if (is_array($p) && !empty($p['id'])) {
                    $payments[(string) $p['id']] = $p;
                }
            }
        }
    }

    $importedCount = 0;
    $skippedCount = 0;
    $totalImportedAmount = 0.0;

    foreach ($payments as $p) {
        $res = syncPaymentToFamiCash($config, $p, 'MANUAL_SYNC', [
            'checkCustomerGroup' => $onlyFamicashGroup,
            'onlyGroupFilter' => $onlyFamicashGroup,
            'syncOwnerUserId' => $auth['userId'],
            'syncGroupId' => $targetGroupId,
        ]);
        if (!empty($res['importedTransaction'])) {
            $importedCount++;
            $totalImportedAmount += round((float) ($p['value'] ?? 0), 2);
        } else {
            $skippedCount++;
        }
    }

    http_response_code(200);
    echo json_encode([
        'ok' => true,
        'balance' => $balance,
        'checkedCount' => count($payments),
        'importedCount' => $importedCount,
        'skippedCount' => $skippedCount,
        'totalImportedAmount' => round($totalImportedAmount, 2),
        'customerGroup' => (string) ($config['ASAAS_CUSTOMER_GROUP'] ?? 'famicash'),
    ]);
} catch (Throwable $e) {
    error_log('FamiCash asaas-sync error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => 'Não foi possível sincronizar recebimentos com o Asaas no momento.']);
}
