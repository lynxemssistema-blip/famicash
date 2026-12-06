<?php
declare(strict_types=1);

/**
 * FamiCash — Exclusão Definitiva de Conta & Dados Pessoais (LGPD Art. 18, VI)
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
    $userId = $auth['userId'];
    $email = $auth['email'];

    if (!checkFileRateLimit('delete_acc:' . $userId, 5, 3600)) {
        http_response_code(429);
        echo json_encode(['error' => 'Muitas tentativas seguidas. Aguarde antes de tentar novamente.']);
        exit;
    }

    if (!empty($auth['profile']['is_super_admin'])) {
        http_response_code(403);
        echo json_encode([
            'error' => 'Para segurança do sistema, transfira a permissão de Super Admin antes de excluir esta conta.',
        ]);
        exit;
    }

    $rawBody = file_get_contents('php://input');
    $input = json_decode($rawBody ?: '{}', true);
    if (!is_array($input)) {
        http_response_code(400);
        echo json_encode(['error' => 'Dados da solicitação inválidos.']);
        exit;
    }

    $confirmation = strtoupper(trim((string) ($input['confirmation'] ?? '')));
    $password = (string) ($input['password'] ?? '');

    if ($confirmation !== 'EXCLUIR') {
        http_response_code(400);
        echo json_encode(['error' => 'Digite EXCLUIR para confirmar a exclusão definitiva da conta.']);
        exit;
    }

    if ($password === '') {
        http_response_code(400);
        echo json_encode(['error' => 'Informe sua senha atual para confirmar a exclusão da conta.']);
        exit;
    }

    $supabaseUrl = rtrim((string) ($config['SUPABASE_URL'] ?? ''), '/');
    $secretKey = (string) ($config['SUPABASE_SECRET_KEY'] ?? '');
    if ($supabaseUrl === '' || $secretKey === '') {
        throw new RuntimeException('Credenciais Supabase ausentes em config.php.');
    }

    // 1. Reautenticar com a senha atual do titular antes de apagar a conta
    $pwCheck = httpJsonRequest('POST', $supabaseUrl . '/auth/v1/token?grant_type=password', [
        'apikey: ' . $secretKey,
        'Content-Type: application/json',
    ], [
        'email' => $email,
        'password' => $password,
    ], 15);

    if ($pwCheck['status'] !== 200 || empty($pwCheck['body']['user']['id']) || (string) $pwCheck['body']['user']['id'] !== $userId) {
        http_response_code(403);
        echo json_encode(['error' => 'Senha atual incorreta. Exclusão cancelada por segurança.']);
        exit;
    }

    // 2. Cancelar eventual assinatura individual no Asaas (best-effort)
    $subId = trim((string) ($auth['profile']['asaas_subscription_id'] ?? ''));
    if ($subId !== '' && trim((string) ($config['ASAAS_API_KEY'] ?? '')) !== '') {
        try {
            asaasRequest($config, 'DELETE', '/subscriptions/' . rawurlencode($subId));
        } catch (Throwable $ignore) {
            // Não bloquear a eliminação de dados por falha externa do gateway
        }
    }

    // 3. Remover fotos de comprovantes pessoais armazenadas no bucket privado (best-effort)
    try {
        $listRes = httpJsonRequest('POST', $supabaseUrl . '/storage/v1/object/list/receipts', [
            'apikey: ' . $secretKey,
            'Authorization: Bearer ' . $secretKey,
            'Content-Type: application/json',
        ], [
            'prefix' => 'personal/' . $userId,
            'limit' => 500,
        ], 15);

        if ($listRes['status'] === 200 && is_array($listRes['body']) && count($listRes['body']) > 0) {
            $prefixes = [];
            foreach ($listRes['body'] as $item) {
                if (is_array($item) && !empty($item['name'])) {
                    $prefixes[] = 'personal/' . $userId . '/' . ltrim((string) $item['name'], '/');
                }
            }
            if (count($prefixes) > 0) {
                httpJsonRequest('DELETE', $supabaseUrl . '/storage/v1/object/receipts', [
                    'apikey: ' . $secretKey,
                    'Authorization: Bearer ' . $secretKey,
                    'Content-Type: application/json',
                ], ['prefixes' => $prefixes], 15);
            }
        }
    } catch (Throwable $ignore) {
        // Continua remoção do usuário no Auth
    }

    // 3b. Limpar vínculos, logs e deduplicação do Assistente WhatsApp (LGPD)
    try {
        supabaseAdminRequest($config, 'DELETE', '/rest/v1/whatsapp_alert_dedup?user_id=eq.' . rawurlencode($userId));
        supabaseAdminRequest($config, 'DELETE', '/rest/v1/whatsapp_assistant_logs?user_id=eq.' . rawurlencode($userId));
        supabaseAdminRequest($config, 'DELETE', '/rest/v1/whatsapp_links?user_id=eq.' . rawurlencode($userId));
    } catch (Throwable $ignore) {
        // Segue exclusão principal
    }

    // 4. Registrar evento anônimo mínimo de auditoria antes de remover auth.users
    supabaseAdminRequest($config, 'POST', '/rest/v1/audit_logs', [
        'user_id' => null,
        'actor_email' => '',
        'actor_name' => 'Titular (conta excluída)',
        'action' => 'lgpd_account_deleted',
        'entity_type' => 'auth',
        'summary' => 'Excluiu conta e dados pessoais nos termos do Art. 18, VI da LGPD',
        'metadata' => ['via' => 'self_service'],
    ]);

    // 5. Excluir usuário definitivo no Supabase Auth (ON DELETE CASCADE remove perfil e dados individuais)
    $delRes = httpJsonRequest('DELETE', $supabaseUrl . '/auth/v1/admin/users/' . rawurlencode($userId), [
        'apikey: ' . $secretKey,
        'Authorization: Bearer ' . $secretKey,
    ], null, 20);

    if ($delRes['status'] >= 400) {
        throw new RuntimeException('Falha ao excluir usuário no Auth.');
    }

    http_response_code(200);
    echo json_encode(['ok' => true]);
} catch (Throwable $e) {
    error_log('FamiCash delete-account error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => 'Não foi possível concluir a exclusão da conta no momento.']);
}
