<?php
declare(strict_types=1);

/**
 * FamiCash — Atribuição de Cadastro/Assinatura vindo de Campanha WhatsApp (?ref=<code>)
 */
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
    $code = is_array($input) ? (preg_replace('/[^A-Za-z0-9_-]/', '', (string) ($input['ref'] ?? '')) ?? '') : '';

    if ($code === '') {
        http_response_code(200);
        echo json_encode(['ok' => true, 'linked' => false]);
        exit;
    }

    $find = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/wa_dispatches?tracking_code=eq.' . rawurlencode($code)
            . '&select=id,click_count,first_clicked_at,registered_user_id&limit=1'
    );
    $row = is_array($find['body'][0] ?? null) ? $find['body'][0] : null;

    if ($row && !empty($row['id']) && empty($row['registered_user_id'])) {
        $nowIso = gmdate('Y-m-d\TH:i:s\Z');
        $patch = [
            'registered_user_id' => $auth['userId'],
            'registered_at' => $nowIso,
        ];
        if (empty($row['first_clicked_at'])) {
            $patch['first_clicked_at'] = $nowIso;
            $patch['last_clicked_at'] = $nowIso;
            $patch['click_count'] = max(1, (int) ($row['click_count'] ?? 0));
        }
        supabaseAdminRequest(
            $config,
            'PATCH',
            '/rest/v1/wa_dispatches?id=eq.' . rawurlencode((string) $row['id']),
            $patch
        );
        http_response_code(200);
        echo json_encode(['ok' => true, 'linked' => true]);
        exit;
    }

    http_response_code(200);
    echo json_encode(['ok' => true, 'linked' => false]);
} catch (Throwable $e) {
    error_log('FamiCash track-signup error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => 'Não foi possível registrar atribuição da campanha.']);
}
