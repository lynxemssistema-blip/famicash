<?php
declare(strict_types=1);

/**
 * Biblioteca compartilhada FamiCash <-> Asaas API v3
 * Acesso HTTP direto bloqueado via .htaccess.
 */

function sendCorsHeaders(string $methods = 'POST, OPTIONS', bool $allowAuthHeader = true): void
{
    header('Content-Type: application/json; charset=utf-8');
    $config = loadAppConfig();
    $appUrl = rtrim((string) ($config['APP_URL'] ?? 'https://famicash.lynxems.com.br'), '/');
    $allowedOrigins = array_values(array_filter([
        $appUrl,
        'http://localhost:5173',
        'http://127.0.0.1:5173',
    ]));
    $origin = trim((string) ($_SERVER['HTTP_ORIGIN'] ?? ''));
    if ($origin !== '' && in_array($origin, $allowedOrigins, true)) {
        header('Access-Control-Allow-Origin: ' . $origin);
        header('Vary: Origin');
    }
    $headers = $allowAuthHeader ? 'Content-Type, Authorization' : 'Content-Type, asaas-access-token';
    header('Access-Control-Allow-Headers: ' . $headers);
    header('Access-Control-Allow-Methods: ' . $methods);
}

/** @return array<string, mixed> */
function loadAppConfig(): array
{
    static $cached = null;
    if (is_array($cached)) {
        return $cached;
    }
    $configPath = __DIR__ . '/config.php';
    if (!file_exists($configPath)) {
        $cached = [];
        return $cached;
    }
    $loaded = require $configPath;
    $cached = is_array($loaded) ? $loaded : [];
    return $cached;
}

function readBearerToken(): string
{
    $auth = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if ($auth === '' && function_exists('apache_request_headers')) {
        $headers = apache_request_headers();
        foreach ($headers as $k => $v) {
            if (strtolower((string) $k) === 'authorization') {
                $auth = (string) $v;
                break;
            }
        }
    }
    if (preg_match('/Bearer\s+(.+)/i', $auth, $m)) {
        return trim($m[1]);
    }
    return '';
}

function checkFileRateLimit(string $bucketKey, int $maxHits = 20, int $windowSeconds = 900): bool
{
    $dir = rtrim(sys_get_temp_dir(), '/\\');
    $path = $dir . DIRECTORY_SEPARATOR . 'famicash_asaas_rl_' . sha1($bucketKey) . '.json';
    $now = time();
    $fp = @fopen($path, 'c+');
    if (!$fp) {
        return true;
    }
    $allowed = true;
    if (flock($fp, LOCK_EX)) {
        rewind($fp);
        $raw = stream_get_contents($fp);
        $hits = json_decode($raw ?: '[]', true);
        if (!is_array($hits)) {
            $hits = [];
        }
        $cutoff = $now - $windowSeconds;
        $hits = array_values(array_filter($hits, static fn($t) => is_int($t) && $t > $cutoff));
        if (count($hits) >= $maxHits) {
            $allowed = false;
        } else {
            $hits[] = $now;
            ftruncate($fp, 0);
            rewind($fp);
            fwrite($fp, json_encode($hits));
        }
        flock($fp, LOCK_UN);
    }
    fclose($fp);
    return $allowed;
}

function httpJsonRequest(
    string $method,
    string $url,
    array $headers,
    ?array $payload = null,
    int $timeout = 30
): array {
    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
    curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, $timeout);
    if ($payload !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($payload, JSON_UNESCAPED_UNICODE));
    }
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);

    if ($raw === false) {
        throw new RuntimeException('Falha de rede externa: ' . $err);
    }

    return ['status' => $status, 'body' => json_decode($raw, true), 'raw' => $raw];
}

/** @return array<string, array<string, mixed>> */
function getAsaasPlanCatalog(): array
{
    return [
        'pro_monthly' => [
            'scope' => 'personal',
            'tier' => 'pro',
            'maxMembers' => 1,
            'value' => 17.90,
            'cycle' => 'MONTHLY',
            'description' => 'FamiCash Pro Mensal',
        ],
        'pro_yearly' => [
            'scope' => 'personal',
            'tier' => 'pro',
            'maxMembers' => 1,
            'value' => 128.88,
            'cycle' => 'YEARLY',
            'description' => 'FamiCash Pro Anual (40% OFF)',
        ],
        'group_2_monthly' => [
            'scope' => 'group',
            'tier' => 'group_2',
            'maxMembers' => 2,
            'value' => 19.90,
            'cycle' => 'MONTHLY',
            'description' => 'FamiCash Grupo 2 Pessoas (Mensal)',
        ],
        'group_2_yearly' => [
            'scope' => 'group',
            'tier' => 'group_2',
            'maxMembers' => 2,
            'value' => 167.16,
            'cycle' => 'YEARLY',
            'description' => 'FamiCash Grupo 2 Pessoas (Anual 30% OFF)',
        ],
        'group_5_monthly' => [
            'scope' => 'group',
            'tier' => 'group_5',
            'maxMembers' => 5,
            'value' => 25.90,
            'cycle' => 'MONTHLY',
            'description' => 'FamiCash Grupo 5 Pessoas (Mensal)',
        ],
        'group_5_yearly' => [
            'scope' => 'group',
            'tier' => 'group_5',
            'maxMembers' => 5,
            'value' => 217.56,
            'cycle' => 'YEARLY',
            'description' => 'FamiCash Grupo 5 Pessoas (Anual 30% OFF)',
        ],
        'group_15_monthly' => [
            'scope' => 'group',
            'tier' => 'group_15',
            'maxMembers' => 15,
            'value' => 31.90,
            'cycle' => 'MONTHLY',
            'description' => 'FamiCash Pacote Amigos 15 Pessoas (Mensal)',
        ],
        'group_15_yearly' => [
            'scope' => 'group',
            'tier' => 'group_15',
            'maxMembers' => 15,
            'value' => 267.96,
            'cycle' => 'YEARLY',
            'description' => 'FamiCash Pacote Amigos 15 Pessoas (Anual 30% OFF)',
        ],
        'group_50_monthly' => [
            'scope' => 'group',
            'tier' => 'group_50',
            'maxMembers' => 50,
            'value' => 41.99,
            'cycle' => 'MONTHLY',
            'description' => 'FamiCash Pacote Amigos 50 Pessoas (Mensal)',
        ],
        'group_50_yearly' => [
            'scope' => 'group',
            'tier' => 'group_50',
            'maxMembers' => 50,
            'value' => 352.72,
            'cycle' => 'YEARLY',
            'description' => 'FamiCash Pacote Amigos 50 Pessoas (Anual 30% OFF)',
        ],
        'event_15_once' => [
            'scope' => 'group',
            'billingMode' => 'ONE_TIME',
            'durationDays' => 30,
            'tier' => 'event_15',
            'maxMembers' => 15,
            'value' => 14.90,
            'cycle' => 'ONCE',
            'description' => 'FamiCash Passe Festa/Viagem 15 Pessoas (30 dias avulso)',
        ],
        'event_50_once' => [
            'scope' => 'group',
            'billingMode' => 'ONE_TIME',
            'durationDays' => 30,
            'tier' => 'event_50',
            'maxMembers' => 50,
            'value' => 24.90,
            'cycle' => 'ONCE',
            'description' => 'FamiCash Passe Evento Grande 50 Pessoas (30 dias avulso)',
        ],
    ];
}

function supabaseAdminRequest(
    array $config,
    string $method,
    string $pathAndQuery,
    ?array $payload = null,
    array $extraHeaders = [],
    int $timeout = 20
): array {
    $supabaseUrl = rtrim((string) ($config['SUPABASE_URL'] ?? ''), '/');
    $secretKey = (string) ($config['SUPABASE_SECRET_KEY'] ?? '');
    if ($supabaseUrl === '' || $secretKey === '') {
        throw new RuntimeException('Credenciais Supabase ausentes em config.php.');
    }
    $headers = array_merge([
        'apikey: ' . $secretKey,
        'Authorization: Bearer ' . $secretKey,
        'Content-Type: application/json',
    ], $extraHeaders);

    return httpJsonRequest($method, $supabaseUrl . $pathAndQuery, $headers, $payload, $timeout);
}

/** @return array{userId: string, email: string, profile: array<string, mixed>} */
function authenticateJwtUser(array $config): array
{
    $supabaseUrl = rtrim((string) ($config['SUPABASE_URL'] ?? ''), '/');
    $secretKey = (string) ($config['SUPABASE_SECRET_KEY'] ?? '');
    $token = readBearerToken();
    if ($token === '' || $supabaseUrl === '' || $secretKey === '') {
        http_response_code(401);
        echo json_encode(['error' => 'Sessão expirada. Faça login novamente.']);
        exit;
    }

    $userCheck = httpJsonRequest('GET', $supabaseUrl . '/auth/v1/user', [
        'apikey: ' . $secretKey,
        'Authorization: Bearer ' . $token,
    ], null, 15);

    if ($userCheck['status'] !== 200 || !is_array($userCheck['body']) || empty($userCheck['body']['id'])) {
        http_response_code(401);
        echo json_encode(['error' => 'Sessão inválida ou expirada. Faça login novamente.']);
        exit;
    }

    $userId = (string) $userCheck['body']['id'];
    $email = strtolower(trim((string) ($userCheck['body']['email'] ?? '')));

    $profRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/profiles?id=eq.' . rawurlencode($userId) . '&select=*&limit=1'
    );
    $profile = is_array($profRes['body']) && isset($profRes['body'][0]) && is_array($profRes['body'][0])
        ? $profRes['body'][0]
        : ['id' => $userId, 'email' => $email, 'full_name' => ''];

    return [
        'userId' => $userId,
        'email' => $email,
        'profile' => $profile,
    ];
}

function asaasRequest(
    array $config,
    string $method,
    string $pathAndQuery,
    ?array $payload = null,
    int $timeout = 30
): array {
    $baseUrl = rtrim((string) ($config['ASAAS_BASE_URL'] ?? 'https://api.asaas.com/v3'), '/');
    $apiKey = trim((string) ($config['ASAAS_API_KEY'] ?? ''));
    if ($apiKey === '' || $apiKey === 'sua_chave_api_asaas') {
        throw new RuntimeException('Chave da API Asaas não configurada em api/config.php.');
    }

    $headers = [
        'Content-Type: application/json',
        'Accept: application/json',
        'User-Agent: FamiCash/1.0',
        'access_token: ' . $apiKey,
    ];

    return httpJsonRequest($method, $baseUrl . $pathAndQuery, $headers, $payload, $timeout);
}

function extractAsaasErrorMessage(array $res, string $fallback): string
{
    $body = $res['body'] ?? null;
    if (is_array($body) && isset($body['errors'][0]['description'])) {
        return (string) $body['errors'][0]['description'];
    }
    if (is_array($body) && isset($body['message'])) {
        return (string) $body['message'];
    }
    return $fallback;
}

function cleanCpfCnpj(string $raw): string
{
    return preg_replace('/\D+/', '', $raw) ?? '';
}

function customerBelongsToGroup(array $customer, string $groupName): bool
{
    $target = mb_strtolower(trim($groupName));
    if ($target === '') {
        return true;
    }
    if (!empty($customer['groupName']) && mb_strtolower(trim((string) $customer['groupName'])) === $target) {
        return true;
    }
    if (is_array($customer['groups'] ?? null)) {
        foreach ($customer['groups'] as $g) {
            $name = is_array($g) ? (string) ($g['name'] ?? '') : (string) $g;
            if (mb_strtolower(trim($name)) === $target) {
                return true;
            }
        }
    }
    return false;
}

/**
 * Garante que o usuário exista como cliente no Asaas SEMPRE dentro do grupo configurado (ex.: "famicash").
 * Se já existir no Asaas pelo ID salvo ou pelo e-mail, atualiza garantindo a associação ao grupo "famicash".
 */
function ensureAsaasCustomerInGroup(
    array $config,
    string $userId,
    string $fullName,
    string $email,
    string $cpfCnpj = '',
    string $phone = ''
): string {
    $targetGroup = trim((string) ($config['ASAAS_CUSTOMER_GROUP'] ?? 'famicash')) ?: 'famicash';
    $cleanName = mb_substr(trim($fullName) ?: (explode('@', $email)[0] ?: 'Cliente FamiCash'), 0, 80);
    $cleanEmail = strtolower(trim($email));
    $cleanDoc = cleanCpfCnpj($cpfCnpj);
    $cleanPhone = cleanCpfCnpj($phone);

    // 1. Verificar se já existe asaas_customer_id no perfil
    $profRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/profiles?id=eq.' . rawurlencode($userId) . '&select=asaas_customer_id,full_name,email&limit=1'
    );
    $profileRow = is_array($profRes['body'][0] ?? null) ? $profRes['body'][0] : [];
    $savedCustomerId = trim((string) ($profileRow['asaas_customer_id'] ?? ''));

    $existingCustomer = null;
    if ($savedCustomerId !== '') {
        $check = asaasRequest($config, 'GET', '/customers/' . rawurlencode($savedCustomerId));
        if ($check['status'] === 200 && is_array($check['body']) && empty($check['body']['deleted'])) {
            $existingCustomer = $check['body'];
        }
    }

    // 2. Caso não tenha ID salvo, buscar por e-mail no Asaas
    if ($existingCustomer === null && $cleanEmail !== '') {
        $search = asaasRequest($config, 'GET', '/customers?email=' . rawurlencode($cleanEmail) . '&limit=5');
        if ($search['status'] === 200 && is_array($search['body']['data'] ?? null)) {
            foreach ($search['body']['data'] as $cand) {
                if (is_array($cand) && empty($cand['deleted']) && !empty($cand['id'])) {
                    $existingCustomer = $cand;
                    break;
                }
            }
        }
    }

    if ($existingCustomer !== null) {
        $custId = (string) $existingCustomer['id'];
        $existingGroups = [];
        if (is_array($existingCustomer['groups'] ?? null)) {
            foreach ($existingCustomer['groups'] as $g) {
                $gName = trim(is_array($g) ? (string) ($g['name'] ?? '') : (string) $g);
                if ($gName !== '') {
                    $existingGroups[] = $gName;
                }
            }
        }
        $existingGroups[] = $targetGroup;
        $uniqueGroups = array_values(array_unique($existingGroups));

        $needsUpdate = !customerBelongsToGroup($existingCustomer, $targetGroup)
            || ($cleanDoc !== '' && cleanCpfCnpj((string) ($existingCustomer['cpfCnpj'] ?? '')) !== $cleanDoc)
            || ($cleanPhone !== '' && cleanCpfCnpj((string) ($existingCustomer['mobilePhone'] ?? '')) !== $cleanPhone);

        if ($needsUpdate) {
            $updatePayload = [
                'name' => $cleanName,
                'email' => $cleanEmail,
                'groupName' => $targetGroup,
                'groupNames' => $uniqueGroups,
                'externalReference' => 'famicash_user:' . $userId,
            ];
            if ($cleanDoc !== '') {
                $updatePayload['cpfCnpj'] = $cleanDoc;
            }
            if ($cleanPhone !== '') {
                $updatePayload['mobilePhone'] = $cleanPhone;
            }
            $upd = asaasRequest($config, 'PUT', '/customers/' . rawurlencode($custId), $updatePayload);
            if ($upd['status'] >= 400) {
                throw new RuntimeException(extractAsaasErrorMessage($upd, 'Não foi possível atualizar o cadastro no Asaas.'));
            }
        }

        if ($savedCustomerId !== $custId) {
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/profiles?id=eq.' . rawurlencode($userId),
                ['asaas_customer_id' => $custId]
            );
        }
        return $custId;
    }

    // 3. Criar novo cliente no Asaas já vinculado ao grupo "famicash"
    $createPayload = [
        'name' => $cleanName,
        'email' => $cleanEmail,
        'groupName' => $targetGroup,
        'groupNames' => [$targetGroup],
        'externalReference' => 'famicash_user:' . $userId,
        'notificationDisabled' => false,
    ];
    if ($cleanDoc !== '') {
        $createPayload['cpfCnpj'] = $cleanDoc;
    }
    if ($cleanPhone !== '') {
        $createPayload['mobilePhone'] = $cleanPhone;
    }

    $created = asaasRequest($config, 'POST', '/customers', $createPayload);
    if ($created['status'] >= 400 || !is_array($created['body']) || empty($created['body']['id'])) {
        throw new RuntimeException(extractAsaasErrorMessage($created, 'Não foi possível registrar o cliente no Asaas.'));
    }

    $custId = (string) $created['body']['id'];
    supabaseAdminRequest(
        $config,
        'PATCH',
        '/rest/v1/profiles?id=eq.' . rawurlencode($userId),
        ['asaas_customer_id' => $custId]
    );

    return $custId;
}

/**
 * Sincroniza um pagamento/evento do Asaas para `asaas_payments`,
 * atualiza o plano Pro do assinante e importa recebimentos confirmados como receita no FamiCash.
 */
function syncPaymentToFamiCash(array $config, array $payment, string $eventType, array $opts = []): array
{
    $paymentId = trim((string) ($payment['id'] ?? ''));
    if ($paymentId === '') {
        return ['synced' => false, 'importedTransaction' => false, 'reason' => 'missing_payment_id'];
    }

    $customerId = trim((string) ($payment['customer'] ?? ''));
    $subscriptionId = trim((string) ($payment['subscription'] ?? ''));
    $externalRef = trim((string) ($payment['externalReference'] ?? ''));
    $status = strtoupper(trim((string) ($payment['status'] ?? 'PENDING')));
    $billingType = strtoupper(trim((string) ($payment['billingType'] ?? 'PIX')));
    $amount = round((float) ($payment['value'] ?? 0), 2);
    $netValue = isset($payment['netValue']) ? round((float) $payment['netValue'], 2) : null;
    $dueDate = substr((string) ($payment['dueDate'] ?? ''), 0, 10) ?: null;
    $paymentDate = substr((string) ($payment['paymentDate'] ?? $payment['confirmedDate'] ?? $dueDate ?? gmdate('Y-m-d')), 0, 10);
    $invoiceUrl = (string) ($payment['invoiceUrl'] ?? $payment['bankSlipUrl'] ?? '');
    $description = mb_substr(trim((string) ($payment['description'] ?? 'Recebimento Asaas')), 0, 90);
    $targetGroupName = trim((string) ($config['ASAAS_CUSTOMER_GROUP'] ?? 'famicash')) ?: 'famicash';

    // 1. Descobrir se existe um usuário ou pacote de grupo do FamiCash associado
    $catalog = getAsaasPlanCatalog();
    $subscriberUserId = null;
    $targetGroupSubId = null;
    $planKey = 'pro_monthly';

    $isOneTimeEvent = false;

    if (preg_match('/^famicash_evt:([0-9a-f\-]{36}):([0-9a-f\-]{36}):([a-z0-9_]+)$/i', $externalRef, $m)) {
        $targetGroupSubId = $m[1];
        $subscriberUserId = $m[2];
        $planKey = strtolower($m[3]);
        $isOneTimeEvent = true;
    } elseif (preg_match('/^famicash_grp:([0-9a-f\-]{36}):([0-9a-f\-]{36}):([a-z0-9_]+)$/i', $externalRef, $m)) {
        $targetGroupSubId = $m[1];
        $subscriberUserId = $m[2];
        $planKey = strtolower($m[3]);
    } elseif (preg_match('/^famicash_sub:([0-9a-f\-]{36}):([a-z0-9_]+)$/i', $externalRef, $m)) {
        $subscriberUserId = $m[1];
        $planKey = strtolower($m[2]);
    }

    if ($targetGroupSubId === null && $subscriptionId !== '') {
        $grpBySub = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/family_groups?asaas_subscription_id=eq.' . rawurlencode($subscriptionId) . '&select=id,plan_tier&limit=1'
        );
        if (is_array($grpBySub['body'][0] ?? null)) {
            $targetGroupSubId = (string) $grpBySub['body'][0]['id'];
            $existingTier = (string) ($grpBySub['body'][0]['plan_tier'] ?? '');
            if (in_array($existingTier, ['group_2', 'group_5', 'group_15', 'group_50'], true)) {
                $isAnnualDesc = $amount >= 100 || str_contains(mb_strtolower($description), 'anual');
                $planKey = $existingTier . ($isAnnualDesc ? '_yearly' : '_monthly');
            }
        }
    }

    if ($subscriberUserId === null && $subscriptionId !== '') {
        $profBySub = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/profiles?asaas_subscription_id=eq.' . rawurlencode($subscriptionId) . '&select=id&limit=1'
        );
        if (is_array($profBySub['body'][0] ?? null)) {
            $subscriberUserId = (string) $profBySub['body'][0]['id'];
        }
    }

    if ($subscriberUserId === null && $customerId !== '') {
        $profByCust = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/profiles?asaas_customer_id=eq.' . rawurlencode($customerId) . '&select=id&limit=1'
        );
        if (is_array($profByCust['body'][0] ?? null)) {
            $subscriberUserId = (string) $profByCust['body'][0]['id'];
        }
    }

    // Buscar dados do cliente no Asaas (verificar grupo "famicash" + nome para descrição/cliente novo)
    $asaasCustomer = null;
    if ($customerId !== '' && (!empty($opts['checkCustomerGroup']) || $subscriberUserId === null)) {
        $cRes = asaasRequest($config, 'GET', '/customers/' . rawurlencode($customerId));
        if ($cRes['status'] === 200 && is_array($cRes['body'])) {
            $asaasCustomer = $cRes['body'];
            // Garantir vínculo no grupo "famicash" se for cliente vindo do app
            if ($subscriberUserId !== null && !customerBelongsToGroup($asaasCustomer, $targetGroupName)) {
                $existingGroups = [];
                if (is_array($asaasCustomer['groups'] ?? null)) {
                    foreach ($asaasCustomer['groups'] as $g) {
                        $gn = trim(is_array($g) ? (string) ($g['name'] ?? '') : (string) $g);
                        if ($gn !== '') $existingGroups[] = $gn;
                    }
                }
                $existingGroups[] = $targetGroupName;
                asaasRequest($config, 'PUT', '/customers/' . rawurlencode($customerId), [
                    'groupName' => $targetGroupName,
                    'groupNames' => array_values(array_unique($existingGroups)),
                ]);
            }
        }
    }

    // 2. Atualizar status do plano (Pacote de Grupo OU Plano Individual do assinante)
    $isPaid = in_array($status, ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'], true)
        || in_array($eventType, ['PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED'], true);
    $isOverdue = $status === 'OVERDUE' || $eventType === 'PAYMENT_OVERDUE';
    $isCanceled = in_array($status, ['REFUNDED', 'DELETED', 'REFUND_REQUESTED'], true)
        || in_array($eventType, ['PAYMENT_REFUNDED', 'PAYMENT_DELETED', 'SUBSCRIPTION_DELETED'], true);

    if ($targetGroupSubId !== null) {
        $planMeta = $catalog[$planKey] ?? null;
        if (!$planMeta || ($planMeta['scope'] ?? '') !== 'group') {
            if ($isOneTimeEvent) {
                $planMeta = $catalog[$amount >= 20 ? 'event_50_once' : 'event_15_once'];
            } else {
                $isAnnual = $amount >= 100 || str_contains(mb_strtolower($description), 'anual');
                $planMeta = $catalog[$isAnnual ? 'group_2_yearly' : 'group_2_monthly'];
            }
        }
        $isOneTimePlan = $isOneTimeEvent || (($planMeta['billingMode'] ?? 'SUBSCRIPTION') === 'ONE_TIME');
        $isYearly = !$isOneTimePlan && (
            ($planMeta['cycle'] ?? 'MONTHLY') === 'YEARLY'
            || str_ends_with($planKey, '_yearly')
            || $amount >= 100
            || str_contains(mb_strtolower($description), 'anual')
        );

        $groupPatch = [];
        if ($subscriptionId !== '' && !$isOneTimePlan) {
            $groupPatch['asaas_subscription_id'] = $subscriptionId;
        }
        if ($isPaid) {
            $days = $isOneTimePlan
                ? ('+' . max(1, (int) ($planMeta['durationDays'] ?? 30)) . ' days')
                : ($isYearly ? '+1 year +3 days' : '+1 month +3 days');
            $groupPatch['plan_tier'] = $planMeta['tier'];
            $groupPatch['max_members'] = (int) $planMeta['maxMembers'];
            $groupPatch['plan_status'] = 'active';
            $groupPatch['plan_expires_at'] = gmdate('Y-m-d\TH:i:s\Z', strtotime($days));
        } elseif ($isOverdue) {
            $groupPatch['plan_status'] = 'past_due';
        } elseif ($isCanceled) {
            $groupPatch['plan_status'] = 'canceled';
        }

        if (!empty($groupPatch)) {
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/family_groups?id=eq.' . rawurlencode($targetGroupSubId),
                $groupPatch
            );
        }

        if ($subscriberUserId !== null && $customerId !== '') {
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/profiles?id=eq.' . rawurlencode($subscriberUserId),
                ['asaas_customer_id' => $customerId]
            );
        }
    } elseif ($subscriberUserId !== null) {
        if ($amount >= 100 || str_contains(mb_strtolower($description), 'anual')) {
            $planKey = 'pro_yearly';
        }
        $profilePatch = ['asaas_customer_id' => $customerId ?: null];
        if ($subscriptionId !== '') {
            $profilePatch['asaas_subscription_id'] = $subscriptionId;
        }
        if ($isPaid) {
            $days = $planKey === 'pro_yearly' ? '+1 year +3 days' : '+1 month +3 days';
            $profilePatch['plan_tier'] = 'pro';
            $profilePatch['plan_status'] = 'active';
            $profilePatch['plan_expires_at'] = gmdate('Y-m-d\TH:i:s\Z', strtotime($days));
        } elseif ($isOverdue) {
            $profilePatch['plan_status'] = 'past_due';
        } elseif ($isCanceled) {
            $profilePatch['plan_status'] = 'canceled';
        }

        supabaseAdminRequest(
            $config,
            'PATCH',
            '/rest/v1/profiles?id=eq.' . rawurlencode($subscriberUserId),
            $profilePatch
        );
    }

    // 3. Registrar / atualizar em asaas_payments
    supabaseAdminRequest(
        $config,
        'POST',
        '/rest/v1/asaas_payments?on_conflict=asaas_payment_id',
        [
            'asaas_payment_id' => $paymentId,
            'asaas_subscription_id' => $subscriptionId ?: null,
            'asaas_customer_id' => $customerId ?: null,
            'user_id' => $subscriberUserId,
            'group_id' => $targetGroupSubId,
            'event_type' => $eventType,
            'billing_type' => $billingType,
            'status' => $status,
            'amount' => $amount,
            'net_value' => $netValue,
            'due_date' => $dueDate,
            'payment_date' => $isPaid ? $paymentDate : null,
            'invoice_url' => $invoiceUrl ?: null,
            'external_reference' => $externalRef ?: null,
            'raw_payload' => $payment,
            'updated_at' => gmdate('Y-m-d\TH:i:s\Z'),
        ],
        ['Prefer: resolution=merge-duplicates,return=minimal']
    );

    // 4. Sincronizar recebimento confirmado como Receita no FamiCash (idempotente por external_id)
    $importedTx = false;
    $onlyGroupFilter = (bool) ($opts['onlyGroupFilter'] ?? false);
    $passesGroup = true;
    if ($onlyGroupFilter) {
        $passesGroup = str_starts_with($externalRef, 'famicash_sub:')
            || str_starts_with($externalRef, 'famicash_grp:')
            || str_starts_with($externalRef, 'famicash_evt:')
            || ($asaasCustomer !== null && customerBelongsToGroup($asaasCustomer, $targetGroupName));
    }

    if ($isPaid && $amount > 0 && $passesGroup) {
        $syncOwnerId = trim((string) ($opts['syncOwnerUserId'] ?? ''));
        $syncGroupId = isset($opts['syncGroupId']) && trim((string) $opts['syncGroupId']) !== ''
            ? trim((string) $opts['syncGroupId'])
            : null;

        if ($syncOwnerId === '') {
            $syncEmail = strtolower(trim((string) ($config['ASAAS_SYNC_EMAIL'] ?? '')));
            if ($syncEmail !== '') {
                $ownerRes = supabaseAdminRequest(
                    $config,
                    'GET',
                    '/rest/v1/profiles?email=eq.' . rawurlencode($syncEmail) . '&select=id&limit=1'
                );
                if (is_array($ownerRes['body'][0] ?? null)) {
                    $syncOwnerId = (string) $ownerRes['body'][0]['id'];
                }
            }
            if ($syncOwnerId === '') {
                $superRes = supabaseAdminRequest(
                    $config,
                    'GET',
                    '/rest/v1/profiles?is_super_admin=eq.true&select=id&limit=1'
                );
                if (is_array($superRes['body'][0] ?? null)) {
                    $syncOwnerId = (string) $superRes['body'][0]['id'];
                }
            }
        }

        if ($syncOwnerId !== '') {
            $extId = 'asaas_' . $paymentId;
            $checkQuery = $syncGroupId !== null
                ? '/rest/v1/transactions?group_id=eq.' . rawurlencode($syncGroupId) . '&external_id=eq.' . rawurlencode($extId) . '&select=id&limit=1'
                : '/rest/v1/transactions?user_id=eq.' . rawurlencode($syncOwnerId) . '&group_id=is.null&external_id=eq.' . rawurlencode($extId) . '&select=id&limit=1';

            $existingTx = supabaseAdminRequest($config, 'GET', $checkQuery);
            $alreadyExists = is_array($existingTx['body']) && count($existingTx['body']) > 0;

            if (!$alreadyExists) {
                $custLabel = $asaasCustomer && !empty($asaasCustomer['name'])
                    ? ' • ' . trim((string) $asaasCustomer['name'])
                    : '';
                $txDesc = mb_substr('Asaas (' . $billingType . '): ' . $description . $custLabel, 0, 95);

                $txInsert = supabaseAdminRequest(
                    $config,
                    'POST',
                    '/rest/v1/transactions',
                    [
                        'user_id' => $syncOwnerId,
                        'group_id' => $syncGroupId,
                        'category_id' => '00000000-0000-4000-a000-000000000105',
                        'type' => 'income',
                        'amount' => $amount,
                        'description' => $txDesc,
                        'transaction_date' => $paymentDate,
                        'reconciled' => true,
                        'reconciled_at' => gmdate('Y-m-d\TH:i:s\Z'),
                        'bank_name' => 'Asaas',
                        'external_id' => $extId,
                    ],
                    ['Prefer: return=representation']
                );

                if ($txInsert['status'] >= 200 && $txInsert['status'] < 300 && is_array($txInsert['body'][0] ?? null)) {
                    $importedTx = true;
                    $txId = (string) $txInsert['body'][0]['id'];
                    supabaseAdminRequest(
                        $config,
                        'PATCH',
                        '/rest/v1/asaas_payments?asaas_payment_id=eq.' . rawurlencode($paymentId),
                        ['synced_transaction_id' => $txId]
                    );
                }
            }
        }
    }

    return [
        'synced' => true,
        'importedTransaction' => $importedTx,
        'status' => $status,
        'isPaid' => $isPaid,
    ];
}

function userHasActiveProAccess(array $config, string $userId, array $profile): bool
{
    if (!empty($profile['is_super_admin'])) {
        return true;
    }

    $now = time();
    $planTier = (string) ($profile['plan_tier'] ?? 'free');
    $planStatus = (string) ($profile['plan_status'] ?? 'active');
    $planExpires = (string) ($profile['plan_expires_at'] ?? '');
    if (
        $planTier === 'pro'
        && in_array($planStatus, ['active', 'canceled'], true)
        && ($planExpires === '' || strtotime($planExpires) > $now)
    ) {
        return true;
    }

    $grpRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/family_members?user_id=eq.' . rawurlencode($userId) . '&select=family_groups(space_kind,plan_tier,plan_status,plan_expires_at)'
    );
    if ($grpRes['status'] === 200 && is_array($grpRes['body'])) {
        foreach ($grpRes['body'] as $row) {
            if (!is_array($row) || !is_array($row['family_groups'] ?? null)) {
                continue;
            }
            $grp = $row['family_groups'];
            $sk = (string) ($grp['space_kind'] ?? 'group');
            $gTier = (string) ($grp['plan_tier'] ?? 'free');
            $gStatus = (string) ($grp['plan_status'] ?? 'active');
            $gExpires = (string) ($grp['plan_expires_at'] ?? '');
            if (
                $sk === 'group'
                && $gTier !== 'free'
                && in_array($gStatus, ['active', 'canceled'], true)
                && ($gExpires === '' || strtotime($gExpires) > $now)
            ) {
                return true;
            }
        }
    }

    return false;
}
