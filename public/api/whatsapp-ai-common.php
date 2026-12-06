<?php
declare(strict_types=1);

/**
 * FamiCash — Motor Multimodal do Assistente Financeiro no WhatsApp
 * Acesso HTTP direto bloqueado via .htaccess.
 *
 * REGRA ANTI-SPAM ABSOLUTA:
 * - NUNCA responde números que NÃO estejam vinculados/verificados em `whatsapp_links`,
 *   exceto durante o handshake explícito "VINCULAR <CÓDIGO_6_DÍGITOS>" ou "SIM <CÓDIGO_6_DÍGITOS>".
 */
require_once __DIR__ . '/evolution-common.php';

const WHATSAPP_FREE_MONTHLY_AI_QUOTA = 5;

function resolveAssistantInstanceName(array $settings, string $fallback = ''): string
{
    $assist = trim((string) ($settings['assistant_instance'] ?? ''));
    if ($assist !== '') return $assist;
    if (trim($fallback) !== '') return trim($fallback);
    return trim((string) ($settings['default_instance'] ?? 'Suporte Lynx')) ?: 'Suporte Lynx';
}

function resolveInstanceApiKey(array $settings, string $instanceName): string
{
    $globalKey = trim((string) ($settings['global_api_key'] ?? ''));
    $instToken = trim((string) ($settings['instance_token'] ?? ''));
    $defInst = trim((string) ($settings['default_instance'] ?? 'Suporte Lynx'));
    $keyToUse = $globalKey !== '' ? $globalKey : $instToken;
    if ($instToken !== '' && mb_strtolower($instanceName) === mb_strtolower($defInst)) {
        $keyToUse = $instToken;
    }
    return $keyToUse;
}

function resolveBotWhatsappPhone(array $settings, string $instanceName): string
{
    $explicit = normalizeWhatsappPhone((string) ($settings['assistant_phone'] ?? ''));
    if ($explicit !== '') {
        return $explicit;
    }

    $apiUrl = trim((string) ($settings['api_url'] ?? ''));
    $globalKey = trim((string) ($settings['global_api_key'] ?? ''));
    $keyToUse = $globalKey !== '' ? $globalKey : trim((string) ($settings['instance_token'] ?? ''));
    if ($apiUrl === '' || $keyToUse === '') {
        return '';
    }

    try {
        $instRes = evolutionRequest($apiUrl, $keyToUse, 'GET', '/instance/fetchInstances', null, 10);
        if ($instRes['status'] >= 200 && $instRes['status'] < 300 && is_array($instRes['body'])) {
            foreach ($instRes['body'] as $item) {
                if (!is_array($item)) continue;
                $instObj = is_array($item['instance'] ?? null) ? $item['instance'] : $item;
                $name = trim((string) ($instObj['instanceName'] ?? $instObj['name'] ?? ''));
                if ($name === '' || mb_strtolower($name) !== mb_strtolower($instanceName)) {
                    continue;
                }
                $ownerJid = (string) (
                    $instObj['ownerJid']
                    ?? $instObj['owner']
                    ?? $item['ownerJid']
                    ?? $instObj['number']
                    ?? $item['number']
                    ?? ''
                );
                $num = normalizeWhatsappPhone($ownerJid);
                if ($num !== '') {
                    return $num;
                }
            }
        }
    } catch (Throwable $ignore) {
        // Fallback silencioso
    }
    return '';
}

function evolutionSendWhatsAppText(
    array $settings,
    string $instanceName,
    string $phoneE164,
    string $text
): array {
    $apiUrl = trim((string) ($settings['api_url'] ?? ''));
    $globalKey = trim((string) ($settings['global_api_key'] ?? ''));
    $keyToUse = resolveInstanceApiKey($settings, $instanceName);
    if ($apiUrl === '' || $keyToUse === '') {
        throw new RuntimeException('Evolution API URL ou API Key não configurada.');
    }

    $targetPhone = normalizeWhatsappPhone($phoneE164);
    if ($targetPhone === '') {
        throw new RuntimeException('Número WhatsApp de destino inválido.');
    }

    $candidates = buildBrPhoneVariants($targetPhone);
    if (empty($candidates)) {
        $candidates = [$targetPhone];
    }

    $lastRes = ['status' => 500, 'body' => null, 'raw' => ''];
    $encodedInstance = rawurlencode($instanceName);

    foreach ($candidates as $candidate) {
        $res = evolutionRequest(
            $apiUrl,
            $keyToUse,
            'POST',
            '/message/sendText/' . $encodedInstance,
            [
                'number' => $candidate,
                'text' => $text,
            ],
            20
        );

        if (($res['status'] === 401 || $res['status'] === 403) && $globalKey !== '' && $keyToUse !== $globalKey) {
            $res = evolutionRequest(
                $apiUrl,
                $globalKey,
                'POST',
                '/message/sendText/' . $encodedInstance,
                [
                    'number' => $candidate,
                    'text' => $text,
                ],
                20
            );
        }

        if ($res['status'] >= 200 && $res['status'] < 400) {
            return $res;
        }

        $lastRes = $res;
        if ($res['status'] !== 400) {
            break;
        }
    }

    throw new RuntimeException(
        extractEvolutionErrorMessage($lastRes, 'Erro HTTP ' . $lastRes['status'] . ' ao enviar mensagem na Evolution API.')
    );
}

/** @return array{base64: string, mime_type: string}|null */
function evolutionFetchMediaBase64(
    array $settings,
    string $instanceName,
    array $messageKey,
    bool $convertToMp4 = false
): ?array {
    $apiUrl = trim((string) ($settings['api_url'] ?? ''));
    $keyToUse = resolveInstanceApiKey($settings, $instanceName);
    if ($apiUrl === '' || $keyToUse === '' || empty($messageKey['id'])) {
        return null;
    }

    $res = evolutionRequest(
        $apiUrl,
        $keyToUse,
        'POST',
        '/chat/getBase64FromMediaMessage/' . rawurlencode($instanceName),
        [
            'message' => ['key' => $messageKey],
            'convertToMp4' => $convertToMp4,
        ],
        25
    );

    if ($res['status'] >= 400 || !is_array($res['body'])) {
        return null;
    }

    $b64 = trim((string) ($res['body']['base64'] ?? ''));
    if ($b64 === '') {
        return null;
    }
    if (str_contains($b64, ',')) {
        $parts = explode(',', $b64, 2);
        $b64 = $parts[1] ?? $b64;
    }

    $mime = trim((string) ($res['body']['mimetype'] ?? $res['body']['mimeType'] ?? ''));
    return ['base64' => $b64, 'mime_type' => $mime];
}

function formatBrlAmount(float $value): string
{
    return 'R$ ' . number_format($value, 2, ',', '.');
}

function logWhatsAppAssistantEvent(array $config, array $row): void
{
    try {
        supabaseAdminRequest($config, 'POST', '/rest/v1/whatsapp_assistant_logs', $row);
    } catch (Throwable $ignore) {
        // Não bloquear resposta ao usuário por erro de log
    }
}

function lookupVerifiedWhatsAppLink(array $config, string $rawPhone): ?array
{
    $variants = buildBrPhoneVariants($rawPhone);
    if (count($variants) === 0) return null;
    $filter = '(' . implode(',', $variants) . ')';
    $res = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/whatsapp_links?phone_e164=in.' . rawurlencode($filter)
            . '&verified_at=not.is.null&enabled=eq.true&select=*&limit=1'
    );
    return is_array($res['body'][0] ?? null) ? $res['body'][0] : null;
}

function countUserMonthlyWhatsAppAiUsage(array $config, string $userId): int
{
    $tz = new DateTimeZone('America/Sao_Paulo');
    $monthStart = (new DateTimeImmutable('now', $tz))
        ->modify('first day of this month')
        ->setTime(0, 0, 0)
        ->setTimezone(new DateTimeZone('UTC'))
        ->format('Y-m-d\TH:i:s\Z');

    $res = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/whatsapp_assistant_logs?user_id=eq.' . rawurlencode($userId)
            . '&direction=eq.inbound&intent=eq.transaction'
            . '&created_at=gte.' . rawurlencode($monthStart)
            . '&select=id'
    );
    return is_array($res['body']) ? count($res['body']) : 0;
}

function getUserSpacesAndCategories(array $config, string $userId): array
{
    $grpRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/family_members?user_id=eq.' . rawurlencode($userId)
            . '&select=group_id,role,family_groups(id,name,space_kind,group_mode,monthly_budget_limit,plan_tier,plan_status,plan_expires_at)'
    );

    $spaces = [];
    if (is_array($grpRes['body'])) {
        foreach ($grpRes['body'] as $row) {
            if (!is_array($row['family_groups'] ?? null)) continue;
            $g = $row['family_groups'];
            $spaces[] = [
                'id' => (string) ($g['id'] ?? ''),
                'name' => (string) ($g['name'] ?? 'Grupo'),
                'space_kind' => (string) ($g['space_kind'] ?? 'group'),
                'group_mode' => (string) ($g['group_mode'] ?? 'continuous'),
                'monthly_budget_limit' => (float) ($g['monthly_budget_limit'] ?? 0),
            ];
        }
    }

    $groupIds = array_values(array_filter(array_map(fn($s) => $s['id'], $spaces)));
    $catFilter = count($groupIds) > 0
        ? 'or=(and(group_id.is.null,user_id.is.null),and(group_id.is.null,user_id.eq.' . $userId . '),group_id.in.(' . implode(',', $groupIds) . '))'
        : 'or=(and(group_id.is.null,user_id.is.null),and(group_id.is.null,user_id.eq.' . $userId . '))';

    $catRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/categories?' . $catFilter . '&select=id,name,type,group_id'
    );
    $categories = is_array($catRes['body']) ? $catRes['body'] : [];

    return ['spaces' => $spaces, 'categories' => $categories];
}

function uploadWhatsAppReceiptImage(
    array $config,
    string $userId,
    ?string $groupId,
    string $base64Data,
    string $mimeType
): ?string {
    $raw = base64_decode($base64Data, true);
    if ($raw === false || strlen($raw) < 32) {
        return null;
    }

    $ext = 'jpg';
    if (str_contains($mimeType, 'png')) $ext = 'png';
    elseif (str_contains($mimeType, 'webp')) $ext = 'webp';

    $prefix = $groupId ? ('group/' . $groupId) : ('personal/' . $userId);
    $path = sprintf('%s/wa_%s_%s.%s', $prefix, gmdate('Ymd_His'), bin2hex(random_bytes(4)), $ext);

    $supabaseUrl = rtrim((string) ($config['SUPABASE_URL'] ?? ''), '/');
    $secretKey = (string) ($config['SUPABASE_SECRET_KEY'] ?? '');

    $ch = curl_init($supabaseUrl . '/storage/v1/object/receipts/' . $path);
    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, 'POST');
    curl_setopt($ch, CURLOPT_HTTPHEADER, [
        'apikey: ' . $secretKey,
        'Authorization: Bearer ' . $secretKey,
        'Content-Type: ' . ($mimeType ?: 'image/jpeg'),
        'x-upsert: true',
    ]);
    curl_setopt($ch, CURLOPT_POSTFIELDS, $raw);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 20);
    curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    return ($code >= 200 && $code < 300) ? $path : null;
}

function buildUserMonthlySummaryText(
    array $config,
    string $userId,
    ?string $groupId,
    string $spaceLabel,
    float $budgetLimit
): array {
    $tz = new DateTimeZone('America/Sao_Paulo');
    $now = new DateTimeImmutable('now', $tz);
    $monthStart = $now->format('Y-m-01');
    $monthEnd = $now->format('Y-m-t');

    $scopeQuery = $groupId
        ? 'group_id=eq.' . rawurlencode($groupId)
        : 'group_id=is.null&user_id=eq.' . rawurlencode($userId);

    $txRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/transactions?' . $scopeQuery
            . '&is_settlement=eq.false'
            . '&transaction_date=gte.' . $monthStart
            . '&transaction_date=lte.' . $monthEnd
            . '&select=type,amount'
    );
    $rows = is_array($txRes['body']) ? $txRes['body'] : [];
    $income = 0.0;
    $expense = 0.0;
    foreach ($rows as $r) {
        $amt = (float) ($r['amount'] ?? 0);
        if (($r['type'] ?? 'expense') === 'income') $income += $amt;
        else $expense += $amt;
    }
    $balance = $income - $expense;
    $base = $budgetLimit > 0 ? $budgetLimit : ($income > 0 ? $income : 0.0);
    $pct = $base > 0 ? round(($expense / $base) * 100, 1) : ($expense > 0 ? 100.0 : 0.0);

    $semaforo = $pct >= 100 ? '🔴 Crítico' : ($pct > 75 ? '🟡 Atenção' : '🟢 Saudável');

    $text = sprintf(
        "📊 *Resumo %s (%s)*\n• Receitas: %s\n• Despesas: %s\n• Saldo: %s\n• Semáforo: *%s* (%.1f%%)",
        $spaceLabel,
        $now->format('m/Y'),
        formatBrlAmount($income),
        formatBrlAmount($expense),
        formatBrlAmount($balance),
        $semaforo,
        $pct
    );

    return [
        'text' => $text,
        'income' => $income,
        'expense' => $expense,
        'balance' => $balance,
        'usagePercent' => $pct,
        'semaforo' => $semaforo,
    ];
}

function createEqualSplitsForGroupTx(
    array $config,
    string $txId,
    string $groupId,
    float $totalAmount
): int {
    $memRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/family_members?group_id=eq.' . rawurlencode($groupId) . '&select=user_id&order=joined_at.asc'
    );
    $members = is_array($memRes['body']) ? $memRes['body'] : [];
    $userIds = array_values(array_filter(array_map(fn($m) => (string) ($m['user_id'] ?? ''), $members)));
    $count = count($userIds);
    if ($count === 0) return 0;

    $totalCents = (int) round($totalAmount * 100);
    $base = intdiv($totalCents, $count);
    $rem = $totalCents - $base * $count;
    $pct = round(100 / $count, 2);

    $payload = [];
    foreach ($userIds as $uid) {
        $extra = $rem > 0 ? 1 : 0;
        if ($rem > 0) $rem--;
        $payload[] = [
            'transaction_id' => $txId,
            'group_id' => $groupId,
            'user_id' => $uid,
            'share_amount' => round(($base + $extra) / 100, 2),
            'share_weight' => 1,
            'share_percent' => $pct,
        ];
    }

    supabaseAdminRequest(
        $config,
        'POST',
        '/rest/v1/transaction_splits',
        $payload,
        ['Prefer: return=minimal']
    );
    return $count;
}

function callGeminiWhatsAppFinanceParser(
    array $config,
    array $parts,
    array $spaces,
    array $categories,
    string $todayDate
): array {
    $geminiKey = trim((string) ($config['GEMINI_API_KEY'] ?? ''));
    $geminiModel = trim((string) ($config['GEMINI_MODEL'] ?? 'gemini-2.5-flash')) ?: 'gemini-2.5-flash';
    if ($geminiKey === '' || $geminiKey === 'sua_chave_google_ai_studio') {
        throw new RuntimeException('GEMINI_API_KEY não configurada em api/config.php.');
    }

    $spaceLines = ["• default (espaço padrão do usuário)"];
    foreach ($spaces as $sp) {
        $spaceLines[] = sprintf(
            '• id="%s" | nome="%s" | tipo=%s | modo=%s',
            $sp['id'],
            $sp['name'],
            $sp['space_kind'],
            $sp['group_mode']
        );
    }

    $catLines = [];
    foreach ($categories as $c) {
        $catLines[] = sprintf('- id="%s" | nome="%s" | tipo=%s | group_id=%s', $c['id'], $c['name'], $c['type'], $c['group_id'] ?? 'global');
    }

    $systemPrompt = "Você é o assistente financeiro inteligente do app brasileiro FamiCash no WhatsApp.\n"
        . "Analise a mensagem do usuário (texto, áudio transcrito por você, ou foto de notinha/comprovante Pix) e retorne JSON.\n"
        . "Data de hoje: {$todayDate}.\n\n"
        . "Espaços do usuário:\n" . implode("\n", $spaceLines) . "\n\n"
        . "Categorias disponíveis:\n" . implode("\n", $catLines) . "\n\n"
        . "Regras:\n"
        . "1. intent='transaction' quando relatar compra, pagamento, gasto, entrada, salário, Pix ou enviar foto de cupom/comprovante.\n"
        . "2. intent='query_balance' quando perguntar saldo, resumo ou quanto gastou no mês.\n"
        . "3. intent='query_bills' quando perguntar vencimentos, contas a pagar ou parcelas próximas.\n"
        . "4. intent='query_splits' quando perguntar sobre rateio, quem deve pra quem no grupo.\n"
        . "5. intent='undo' quando pedir para apagar/desfazer o último lançamento.\n"
        . "6. intent='help' quando cumprimentar ou pedir ajuda.\n"
        . "7. Em 'transcript', coloque exatamente o que o usuário disse/pediu em português (no caso de áudio, transcreva o áudio).\n"
        . "8. Em 'target_group_id', coloque o UUID do grupo SOMENTE se o usuário mencionar claramente esse grupo (ex: 'no grupo Casa', 'do churrasco'); caso contrário deixe ''.\n"
        . "9. Em 'split_equal', marque true se o usuário mencionar dividir/rachar ('rachar', 'dividir', 'ratear') ou enviar para um grupo em modo='event'.\n"
        . "10. amount deve ser número positivo (em reais). Se não for lançamento financeiro, amount=0.";

    $contentParts = array_merge([['text' => $systemPrompt]], $parts);
    $geminiUrl = sprintf(
        'https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent',
        rawurlencode($geminiModel)
    );

    $res = httpJsonRequest(
        'POST',
        $geminiUrl,
        ['Content-Type: application/json', 'x-goog-api-key: ' . $geminiKey],
        [
            'contents' => [['parts' => $contentParts]],
            'generationConfig' => [
                'temperature' => 0.1,
                'responseMimeType' => 'application/json',
                'responseSchema' => [
                    'type' => 'OBJECT',
                    'properties' => [
                        'intent' => [
                            'type' => 'STRING',
                            'enum' => ['transaction', 'query_balance', 'query_bills', 'query_splits', 'undo', 'help', 'unknown'],
                        ],
                        'type' => ['type' => 'STRING', 'enum' => ['expense', 'income']],
                        'amount' => ['type' => 'NUMBER'],
                        'description' => ['type' => 'STRING'],
                        'transaction_date' => ['type' => 'STRING'],
                        'category_id' => ['type' => 'STRING'],
                        'target_group_id' => ['type' => 'STRING'],
                        'split_equal' => ['type' => 'BOOLEAN'],
                        'transcript' => ['type' => 'STRING'],
                        'confidence' => ['type' => 'STRING', 'enum' => ['high', 'medium', 'low']],
                    ],
                    'required' => [
                        'intent',
                        'type',
                        'amount',
                        'description',
                        'transaction_date',
                        'category_id',
                        'target_group_id',
                        'split_equal',
                        'transcript',
                        'confidence',
                    ],
                ],
            ],
        ],
        35
    );

    if ($res['status'] >= 400 || !is_array($res['body'])) {
        throw new RuntimeException('Falha ao consultar a IA Gemini.');
    }

    $rawJson = (string) ($res['body']['candidates'][0]['content']['parts'][0]['text'] ?? '');
    $parsed = json_decode($rawJson, true);
    if (!is_array($parsed)) {
        throw new RuntimeException('Retorno inesperado da IA.');
    }
    return $parsed;
}

/** @return array<string, mixed> */
function executeWhatsAppAssistantMessage(array $config, array $payload): array
{
    $data = is_array($payload['data'] ?? null) ? $payload['data'] : [];
    $key = is_array($data['key'] ?? null) ? $data['key'] : [];
    $waMessageId = trim((string) ($key['id'] ?? ''));
    $remoteJid = trim((string) ($key['remoteJidAlt'] ?? $key['remoteJid'] ?? ''));
    $phone = normalizeWhatsappPhone($remoteJid);
    if ($phone === '') {
        return ['ok' => true, 'action' => 'ignored', 'replied' => false];
    }

    // Deduplicação idempotente por wa_message_id (retries de webhook nunca duplicam)
    if ($waMessageId !== '') {
        $dupRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/whatsapp_assistant_logs?wa_message_id=eq.' . rawurlencode($waMessageId) . '&select=id&limit=1'
        );
        if (is_array($dupRes['body']) && count($dupRes['body']) > 0) {
            return ['ok' => true, 'action' => 'duplicate_ignored', 'replied' => false];
        }
    }

    $msg = is_array($data['message'] ?? null) ? $data['message'] : [];
    $rawText = trim((string) (
        $msg['conversation']
        ?? ($msg['extendedTextMessage']['text'] ?? null)
        ?? ($msg['imageMessage']['caption'] ?? null)
        ?? ($msg['buttonsResponseMessage']['selectedDisplayText'] ?? null)
        ?? ($msg['listResponseMessage']['title'] ?? null)
        ?? ($data['text'] ?? '')
    ));

    $settings = getMergedEvolutionSettings($config);
    $payloadInstance = trim((string) ($payload['instance'] ?? ''));
    $instanceName = resolveAssistantInstanceName($settings, $payloadInstance);
    $variants = buildBrPhoneVariants($phone);
    $phoneFilter = '(' . implode(',', $variants) . ')';

    // 1. Handshake explícito de vínculo: "VINCULAR 123456" ou "SIM 123456"
    if (preg_match('/^\s*(?:VINCULAR|SIM|CONFIRMAR)\s+(\d{6})\s*$/i', $rawText, $m)) {
        $code = $m[1];
        $codeHash = hash('sha256', $code);
        $nowIso = gmdate('Y-m-d\TH:i:s\Z');

        $pendingRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/whatsapp_links?phone_e164=in.' . rawurlencode($phoneFilter)
                . '&verification_code_hash=eq.' . rawurlencode($codeHash)
                . '&verification_expires_at=gt.' . rawurlencode($nowIso)
                . '&select=*&limit=1'
        );

        $linkRow = is_array($pendingRes['body'][0] ?? null) ? $pendingRes['body'][0] : null;
        if (!$linkRow) {
            return ['ok' => true, 'action' => 'invalid_otp_silent', 'replied' => false];
        }

        $userId = (string) $linkRow['user_id'];
        supabaseAdminRequest(
            $config,
            'PATCH',
            '/rest/v1/whatsapp_links?user_id=eq.' . rawurlencode($userId),
            [
                'phone_e164' => $phone,
                'verified_at' => $nowIso,
                'consent_accepted_at' => $nowIso,
                'verification_code_hash' => null,
                'verification_expires_at' => null,
                'enabled' => true,
                'updated_at' => $nowIso,
            ]
        );
        // Sincronizar telefone verificado também no perfil do usuário
        supabaseAdminRequest(
            $config,
            'PATCH',
            '/rest/v1/profiles?id=eq.' . rawurlencode($userId),
            ['phone' => $phone]
        );

        $reply = "✅ *WhatsApp conectado ao FamiCash com sucesso!*\n\n"
            . "Agora você pode enviar por aqui:\n"
            . "• 🎙️ *Áudio ou texto:* _\"Gastei 85 no mercado\"_ ou _\"Paguei 220 de carne no grupo Churrasco\"_\n"
            . "• 📷 *Foto:* cupom fiscal ou comprovante Pix\n"
            . "• 💬 *Comandos:* *saldo*, *vencimentos*, *rateio*, *desfazer*, *ajuda*";

        evolutionSendWhatsAppText($settings, $instanceName, $phone, $reply);
        logWhatsAppAssistantEvent($config, [
            'user_id' => $userId,
            'phone_e164' => $phone,
            'wa_message_id' => $waMessageId !== '' ? $waMessageId : null,
            'direction' => 'inbound',
            'media_type' => 'text',
            'intent' => 'verify_otp',
            'transcript' => 'VINCULAR ***',
            'reply_preview' => mb_substr($reply, 0, 180),
        ]);

        return ['ok' => true, 'action' => 'verified', 'replied' => true];
    }

    // 2. Somente processar se este telefone tiver vínculo ativo verificado! (SILÊNCIO ABSOLUTO para terceiros)
    $link = lookupVerifiedWhatsAppLink($config, $phone);
    if (!$link) {
        return ['ok' => true, 'action' => 'unlinked_silent', 'replied' => false];
    }

    $userId = (string) $link['user_id'];
    $profRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/profiles?id=eq.' . rawurlencode($userId) . '&select=*&limit=1'
    );
    $profile = is_array($profRes['body'][0] ?? null) ? $profRes['body'][0] : [];
    $appUrl = rtrim((string) ($config['APP_URL'] ?? 'https://famicash.lynxems.com.br'), '/');

    $normalizedCmd = mb_strtolower(trim($rawText));
    $spacesCats = getUserSpacesAndCategories($config, $userId);
    $spaces = $spacesCats['spaces'];
    $categories = $spacesCats['categories'];

    $defaultSpaceType = (string) ($link['default_space_type'] ?? 'personal');
    $defaultGroupId = ($defaultSpaceType === 'group' && !empty($link['default_group_id']))
        ? (string) $link['default_group_id']
        : null;

    $findSpaceById = static function (?string $gid) use ($spaces): ?array {
        if (!$gid) return null;
        foreach ($spaces as $s) {
            if ($s['id'] === $gid) return $s;
        }
        return null;
    };

    // 3. Comandos instantâneos sem consumir IA
    if (in_array($normalizedCmd, ['pausar alertas', 'desativar alertas'], true)) {
        supabaseAdminRequest(
            $config,
            'PATCH',
            '/rest/v1/whatsapp_links?user_id=eq.' . rawurlencode($userId),
            [
                'alert_due_bills' => false,
                'alert_thermometer' => false,
                'alert_group_splits' => false,
                'alert_weekly_summary' => false,
                'updated_at' => gmdate('Y-m-d\TH:i:s\Z'),
            ]
        );
        $reply = "🔕 Alertas automáticos pausados! Você ainda pode continuar lançando gastos por aqui ou reativar os alertas no app ({$appUrl}).";
        evolutionSendWhatsAppText($settings, $instanceName, $phone, $reply);
        return ['ok' => true, 'action' => 'alerts_paused', 'replied' => true];
    }

    if (in_array($normalizedCmd, ['ajuda', 'menu', 'comandos', 'oi', 'olá', 'ola'], true)) {
        $reply = "👋 *Assistente FamiCash*\n\n"
            . "Mande um *áudio*, *texto* ou *foto de notinha/Pix* que eu lanço pra você:\n"
            . "• _\"Gastei 64 na farmácia\"_\n"
            . "• _\"Paguei 180 de churrasco no grupo Amigos\"_\n"
            . "• _\"Recebi 1500 freelance\"_\n\n"
            . "Atalhos rápidos: *saldo*, *vencimentos*, *rateio*, *desfazer*, *pausar alertas*.";
        evolutionSendWhatsAppText($settings, $instanceName, $phone, $reply);
        logWhatsAppAssistantEvent($config, [
            'user_id' => $userId,
            'phone_e164' => $phone,
            'wa_message_id' => $waMessageId !== '' ? $waMessageId : null,
            'direction' => 'inbound',
            'media_type' => 'text',
            'intent' => 'help',
            'transcript' => $rawText,
            'reply_preview' => mb_substr($reply, 0, 180),
        ]);
        return ['ok' => true, 'action' => 'help_sent', 'replied' => true];
    }

    if (in_array($normalizedCmd, ['saldo', 'resumo', 'extrato'], true)) {
        $sp = $findSpaceById($defaultGroupId);
        $label = $sp ? ('Grupo: ' . $sp['name']) : 'Minha Conta';
        $budget = $sp ? (float) $sp['monthly_budget_limit'] : (float) ($profile['monthly_budget_limit'] ?? 0);
        $summary = buildUserMonthlySummaryText($config, $userId, $sp ? $sp['id'] : null, $label, $budget);
        evolutionSendWhatsAppText($settings, $instanceName, $phone, $summary['text']);
        logWhatsAppAssistantEvent($config, [
            'user_id' => $userId,
            'phone_e164' => $phone,
            'wa_message_id' => $waMessageId !== '' ? $waMessageId : null,
            'direction' => 'inbound',
            'media_type' => 'text',
            'intent' => 'query_balance',
            'transcript' => $rawText,
            'group_id' => $sp ? $sp['id'] : null,
            'reply_preview' => mb_substr($summary['text'], 0, 180),
        ]);
        return ['ok' => true, 'action' => 'summary_sent', 'replied' => true];
    }

    if (in_array($normalizedCmd, ['desfazer', 'cancelar ultimo', 'cancelar último'], true)) {
        $cutoffIso = gmdate('Y-m-d\TH:i:s\Z', time() - 600);
        $lastLogRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/whatsapp_assistant_logs?user_id=eq.' . rawurlencode($userId)
                . '&intent=eq.transaction&created_transaction_id=not.is.null'
                . '&created_at=gte.' . rawurlencode($cutoffIso)
                . '&select=id,created_transaction_id&order=created_at.desc&limit=1'
        );
        $lastTxId = (string) ($lastLogRes['body'][0]['created_transaction_id'] ?? '');
        if ($lastTxId === '') {
            $reply = '⚠️ Não encontrei nenhum lançamento via WhatsApp nos últimos 10 minutos para desfazer. Você pode editar ou excluir direto no app.';
            evolutionSendWhatsAppText($settings, $instanceName, $phone, $reply);
            return ['ok' => true, 'action' => 'undo_empty', 'replied' => true];
        }
        supabaseAdminRequest($config, 'DELETE', '/rest/v1/transactions?id=eq.' . rawurlencode($lastTxId));
        $reply = '↩️ Lançamento anterior desfeito e removido do FamiCash com sucesso!';
        evolutionSendWhatsAppText($settings, $instanceName, $phone, $reply);
        logWhatsAppAssistantEvent($config, [
            'user_id' => $userId,
            'phone_e164' => $phone,
            'wa_message_id' => $waMessageId !== '' ? $waMessageId : null,
            'direction' => 'inbound',
            'media_type' => 'text',
            'intent' => 'undo',
            'transcript' => $rawText,
            'reply_preview' => $reply,
        ]);
        return ['ok' => true, 'action' => 'undone', 'replied' => true];
    }

    if (in_array($normalizedCmd, ['vencimentos', 'contas'], true)) {
        $tz = new DateTimeZone('America/Sao_Paulo');
        $todayBr = (new DateTimeImmutable('now', $tz))->format('Y-m-d');
        $limitBr = (new DateTimeImmutable('+7 days', $tz))->format('Y-m-d');
        $scopeQuery = $defaultGroupId
            ? 'group_id=eq.' . rawurlencode($defaultGroupId)
            : 'group_id=is.null&user_id=eq.' . rawurlencode($userId);

        $billsRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/scheduled_items?' . $scopeQuery
                . '&status=eq.active&next_due_date=gte.' . $todayBr
                . '&next_due_date=lte.' . $limitBr
                . '&select=title,amount,type,next_due_date&order=next_due_date.asc&limit=6'
        );
        $bills = is_array($billsRes['body']) ? $billsRes['body'] : [];
        if (count($bills) === 0) {
            $reply = '✅ Nenhuma conta ou parcela programada para os próximos 7 dias neste espaço.';
        } else {
            $lines = ["📅 *Próximos vencimentos (7 dias):*"];
            foreach ($bills as $b) {
                $dBr = date('d/m', strtotime((string) $b['next_due_date']));
                $lines[] = sprintf('• %s — *%s* (%s)', $dBr, (string) $b['title'], formatBrlAmount((float) $b['amount']));
            }
            $reply = implode("\n", $lines);
        }
        evolutionSendWhatsAppText($settings, $instanceName, $phone, $reply);
        return ['ok' => true, 'action' => 'bills_sent', 'replied' => true];
    }

    // 4. Detectar mídia (áudio ou imagem) e verificar cota do plano
    $hasAudio = isset($msg['audioMessage']) && is_array($msg['audioMessage']);
    $hasImage = isset($msg['imageMessage']) && is_array($msg['imageMessage']);
    $mediaType = $hasAudio ? 'audio' : ($hasImage ? 'image' : 'text');

    if (!$hasAudio && !$hasImage && $rawText === '') {
        return ['ok' => true, 'action' => 'empty_ignored', 'replied' => false];
    }

    $hasPro = userHasActiveProAccess($config, $userId, $profile);
    if (!$hasPro) {
        $used = countUserMonthlyWhatsAppAiUsage($config, $userId);
        if ($used >= WHATSAPP_FREE_MONTHLY_AI_QUOTA) {
            $reply = sprintf(
                "🔒 Você já utilizou os %d lançamentos gratuitos deste mês pelo WhatsApp.\n\nAssine o *FamiCash Pro* ou ative um *Pacote de Grupo* no app para usar áudio, foto e texto ilimitados:\n%s",
                WHATSAPP_FREE_MONTHLY_AI_QUOTA,
                $appUrl
            );
            evolutionSendWhatsAppText($settings, $instanceName, $phone, $reply);
            return ['ok' => true, 'action' => 'quota_reached', 'replied' => true];
        }
    }

    $tz = new DateTimeZone('America/Sao_Paulo');
    $todayDate = (new DateTimeImmutable('now', $tz))->format('Y-m-d');

    $parts = [];
    if ($rawText !== '') {
        $parts[] = ['text' => "Mensagem do usuário: \"{$rawText}\""];
    }

    $fetchedMedia = null;
    if ($hasAudio) {
        $fetchedMedia = evolutionFetchMediaBase64($settings, $instanceName, $key, false);
        if (!$fetchedMedia) {
            evolutionSendWhatsAppText($settings, $instanceName, $phone, '⚠️ Não consegui baixar este áudio. Tente enviar novamente ou digite em texto.');
            return ['ok' => true, 'action' => 'audio_fetch_failed', 'replied' => true];
        }
        $mime = $fetchedMedia['mime_type'] !== '' ? explode(';', $fetchedMedia['mime_type'])[0] : 'audio/ogg';
        $parts[] = ['inline_data' => ['mime_type' => $mime, 'data' => $fetchedMedia['base64']]];
    } elseif ($hasImage) {
        $fetchedMedia = evolutionFetchMediaBase64($settings, $instanceName, $key, false);
        if (!$fetchedMedia) {
            evolutionSendWhatsAppText($settings, $instanceName, $phone, '⚠️ Não consegui abrir essa foto. Tente enviar novamente com boa iluminação.');
            return ['ok' => true, 'action' => 'image_fetch_failed', 'replied' => true];
        }
        $mime = $fetchedMedia['mime_type'] !== '' ? explode(';', $fetchedMedia['mime_type'])[0] : 'image/jpeg';
        $parts[] = ['inline_data' => ['mime_type' => $mime, 'data' => $fetchedMedia['base64']]];
    }

    $parsed = callGeminiWhatsAppFinanceParser($config, $parts, $spaces, $categories, $todayDate);
    $intent = (string) ($parsed['intent'] ?? 'unknown');
    $transcript = mb_substr(trim((string) ($parsed['transcript'] ?? $rawText)), 0, 280);

    if ($intent === 'query_balance') {
        $sp = $findSpaceById(trim((string) ($parsed['target_group_id'] ?? '')) ?: $defaultGroupId);
        $label = $sp ? ('Grupo: ' . $sp['name']) : 'Minha Conta';
        $budget = $sp ? (float) $sp['monthly_budget_limit'] : (float) ($profile['monthly_budget_limit'] ?? 0);
        $summary = buildUserMonthlySummaryText($config, $userId, $sp ? $sp['id'] : null, $label, $budget);
        evolutionSendWhatsAppText($settings, $instanceName, $phone, $summary['text']);
        return ['ok' => true, 'action' => 'ai_query_balance', 'replied' => true];
    }

    if ($intent !== 'transaction' || (float) ($parsed['amount'] ?? 0) <= 0) {
        $reply = "🤔 Não identifiquei valor e descrição para lançar.\nExemplo: _\"Gastei 52,90 no mercado\"_ ou envie foto da notinha.";
        evolutionSendWhatsAppText($settings, $instanceName, $phone, $reply);
        logWhatsAppAssistantEvent($config, [
            'user_id' => $userId,
            'phone_e164' => $phone,
            'wa_message_id' => $waMessageId !== '' ? $waMessageId : null,
            'direction' => 'inbound',
            'media_type' => $mediaType,
            'intent' => $intent,
            'transcript' => $transcript,
            'reply_preview' => mb_substr($reply, 0, 180),
        ]);
        return ['ok' => true, 'action' => 'unrecognized', 'replied' => true];
    }

    // 5. Resolver espaço, categoria e upload de comprovante se houver imagem
    $txType = ($parsed['type'] ?? 'expense') === 'income' ? 'income' : 'expense';
    $amount = round((float) $parsed['amount'], 2);
    $description = mb_substr(trim((string) ($parsed['description'] ?? 'Lançamento WhatsApp')), 0, 80) ?: 'Lançamento WhatsApp';
    $txDate = trim((string) ($parsed['transaction_date'] ?? $todayDate));
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $txDate)) {
        $txDate = $todayDate;
    }

    $requestedGroupId = trim((string) ($parsed['target_group_id'] ?? ''));
    $resolvedSpace = $findSpaceById($requestedGroupId !== '' ? $requestedGroupId : $defaultGroupId);
    $finalGroupId = $resolvedSpace ? $resolvedSpace['id'] : null;

    // Validar categoria para o tipo e espaço escolhido
    $validCatIds = [];
    $fallbackCatId = null;
    foreach ($categories as $c) {
        if (($c['type'] ?? 'expense') !== $txType) continue;
        $cg = $c['group_id'] ?? null;
        if ($finalGroupId === null && $cg !== null) continue;
        if ($finalGroupId !== null && $cg !== null && $cg !== $finalGroupId) continue;
        $validCatIds[$c['id']] = (string) $c['name'];
        if ($fallbackCatId === null) $fallbackCatId = (string) $c['id'];
    }
    $catId = trim((string) ($parsed['category_id'] ?? ''));
    if (!isset($validCatIds[$catId])) {
        $catId = $fallbackCatId ?? '';
    }
    $catName = $catId !== '' && isset($validCatIds[$catId]) ? $validCatIds[$catId] : 'Geral';

    $receiptPath = null;
    if ($hasImage && is_array($fetchedMedia) && !empty($fetchedMedia['base64'])) {
        $receiptPath = uploadWhatsAppReceiptImage(
            $config,
            $userId,
            $finalGroupId,
            $fetchedMedia['base64'],
            $fetchedMedia['mime_type'] ?: 'image/jpeg'
        );
    }

    $shouldSplit = $finalGroupId !== null
        && $txType === 'expense'
        && ((($resolvedSpace['group_mode'] ?? 'continuous') === 'event') || !empty($parsed['split_equal']));

    $sourceTag = $hasAudio ? 'whatsapp_audio' : ($hasImage ? 'whatsapp_photo' : 'whatsapp_text');

    $txInsert = supabaseAdminRequest(
        $config,
        'POST',
        '/rest/v1/transactions',
        [
            'user_id' => $userId,
            'group_id' => $finalGroupId,
            'category_id' => $catId !== '' ? $catId : null,
            'type' => $txType,
            'amount' => $amount,
            'description' => $description,
            'transaction_date' => $txDate,
            'receipt_path' => $receiptPath,
            'paid_by_user_id' => $finalGroupId !== null ? $userId : null,
            'split_mode' => $shouldSplit ? 'equal' : 'none',
            'is_settlement' => false,
            'source' => $sourceTag,
            'source_transcript' => $transcript !== '' ? $transcript : null,
        ],
        ['Prefer: return=representation']
    );

    if ($txInsert['status'] >= 400 || empty($txInsert['body'][0]['id'])) {
        throw new RuntimeException('Não foi possível salvar o lançamento no Supabase.');
    }

    $createdTxId = (string) $txInsert['body'][0]['id'];
    $splitCount = 0;
    if ($shouldSplit && $finalGroupId !== null) {
        $splitCount = createEqualSplitsForGroupTx($config, $createdTxId, $finalGroupId, $amount);
    }

    $spaceLabel = $resolvedSpace ? ('Grupo: ' . $resolvedSpace['name']) : 'Minha Conta (Privada)';
    $budgetLimit = $resolvedSpace
        ? (float) $resolvedSpace['monthly_budget_limit']
        : (float) ($profile['monthly_budget_limit'] ?? 0);

    // Auditoria
    supabaseAdminRequest($config, 'POST', '/rest/v1/audit_logs', [
        'user_id' => $userId,
        'actor_email' => (string) ($profile['email'] ?? ''),
        'actor_name' => (string) ($profile['full_name'] ?? ''),
        'group_id' => $finalGroupId,
        'action' => 'whatsapp_tx_created',
        'entity_type' => 'transactions',
        'entity_id' => $createdTxId,
        'summary' => sprintf('Lançou via WhatsApp (%s): "%s" (%s)', $mediaType, $description, formatBrlAmount($amount)),
        'metadata' => ['source' => $sourceTag, 'split_count' => $splitCount],
    ]);

    // Semáforo atualizado
    $summary = buildUserMonthlySummaryText($config, $userId, $finalGroupId, $spaceLabel, $budgetLimit);
    $tipoLabel = $txType === 'income' ? 'Receita' : 'Despesa';
    $replyLines = [
        "✅ *{$tipoLabel} registrada no FamiCash!*",
        "• *{$description}*: *" . formatBrlAmount($amount) . "*",
        "• Categoria: {$catName} | Data: " . date('d/m/Y', strtotime($txDate)),
        "• Espaço: {$spaceLabel}",
    ];
    if ($splitCount > 1) {
        $replyLines[] = sprintf("• 🤝 Rateio igual aplicado para *%d pessoas* (%s cada)", $splitCount, formatBrlAmount($amount / $splitCount));
    }
    if (!empty($link['alert_thermometer']) && $summary['usagePercent'] > 75) {
        $replyLines[] = sprintf("⚠️ *Semáforo:* %s (%.1f%% do orçamento do mês)", $summary['semaforo'], $summary['usagePercent']);
    }
    $replyLines[] = "_Responda *desfazer* em até 10 min para cancelar._";
    $replyText = implode("\n", $replyLines);

    evolutionSendWhatsAppText($settings, $instanceName, $phone, $replyText);

    logWhatsAppAssistantEvent($config, [
        'user_id' => $userId,
        'phone_e164' => $phone,
        'wa_message_id' => $waMessageId !== '' ? $waMessageId : null,
        'direction' => 'inbound',
        'media_type' => $mediaType,
        'intent' => 'transaction',
        'transcript' => $transcript,
        'created_transaction_id' => $createdTxId,
        'group_id' => $finalGroupId,
        'reply_preview' => mb_substr($replyText, 0, 180),
    ]);

    return ['ok' => true, 'action' => 'transaction_created', 'replied' => true, 'transactionId' => $createdTxId];
}
