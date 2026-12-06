<?php
declare(strict_types=1);

/**
 * FamiCash — API Autenticada do Assistente WhatsApp (Vínculo OTP, Preferências, Teste e Avisos de Rateio)
 */
require_once __DIR__ . '/whatsapp-ai-common.php';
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
    $profile = $auth['profile'];

    $rawBody = file_get_contents('php://input');
    $input = json_decode($rawBody ?: '{}', true);
    if (!is_array($input)) {
        http_response_code(400);
        echo json_encode(['error' => 'Payload inválido.']);
        exit;
    }

    $action = trim((string) ($input['action'] ?? 'get_status'));
    $settings = getMergedEvolutionSettings($config);
    $instanceName = resolveAssistantInstanceName($settings);
    $botPhone = resolveBotWhatsappPhone($settings, $instanceName);
    $appUrl = rtrim((string) ($config['APP_URL'] ?? 'https://famicash.lynxems.com.br'), '/');

    $loadStatusPayload = static function () use ($config, $userId, $profile, $instanceName, $botPhone): array {
        $linkRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/whatsapp_links?user_id=eq.' . rawurlencode($userId) . '&select=*&limit=1'
        );
        $link = is_array($linkRes['body'][0] ?? null) ? $linkRes['body'][0] : null;
        $logsRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/whatsapp_assistant_logs?user_id=eq.' . rawurlencode($userId)
                . '&select=id,direction,media_type,intent,transcript,reply_preview,created_at&order=created_at.desc&limit=8'
        );
        $monthlyCount = countUserMonthlyWhatsAppAiUsage($config, $userId);
        $verified = !empty($link['verified_at']);
        $phone = (string) ($link['phone_e164'] ?? ($profile['phone'] ?? ''));

        return [
            'ok' => true,
            'status' => [
                'linked' => $link !== null,
                'verified' => $verified,
                'enabled' => $link ? (bool) ($link['enabled'] ?? true) : true,
                'phone_e164' => $phone,
                'bot_phone' => $botPhone,
                'bot_instance' => resolveInstanceDisplayName($instanceName, getMergedEvolutionSettings($config)),
                'default_space_type' => (string) ($link['default_space_type'] ?? 'personal'),
                'default_group_id' => $link['default_group_id'] ?? null,
                'alert_due_bills' => $link ? (bool) ($link['alert_due_bills'] ?? true) : true,
                'alert_thermometer' => $link ? (bool) ($link['alert_thermometer'] ?? true) : true,
                'alert_group_splits' => $link ? (bool) ($link['alert_group_splits'] ?? true) : true,
                'alert_weekly_summary' => $link ? (bool) ($link['alert_weekly_summary'] ?? false) : false,
                'verified_at' => $link['verified_at'] ?? null,
                'pending_code_expires_at' => $link['verification_expires_at'] ?? null,
                'monthly_ai_count' => $monthlyCount,
                'recent_logs' => is_array($logsRes['body']) ? $logsRes['body'] : [],
            ],
        ];
    };

    if ($action === 'get_status') {
        http_response_code(200);
        echo json_encode($loadStatusPayload());
        exit;
    }

    if ($action === 'start_link') {
        if (!checkFileRateLimit('wa_otp:' . $userId, 5, 900)) {
            http_response_code(429);
            echo json_encode(['error' => 'Muitas solicitações de código seguidas. Aguarde alguns minutos.']);
            exit;
        }

        $rawPhone = (string) ($input['phone'] ?? ($profile['phone'] ?? ''));
        $phoneE164 = normalizeWhatsappPhone($rawPhone);
        if ($phoneE164 === '' || !str_starts_with($phoneE164, '55') || strlen($phoneE164) < 12) {
            http_response_code(400);
            echo json_encode(['error' => 'Informe um telefone brasileiro válido com DDD (ex.: (31) 99557-4906).']);
            exit;
        }

        // Garantir que este telefone não pertence a outro usuário já verificado
        $variants = buildBrPhoneVariants($phoneE164);
        $filter = '(' . implode(',', $variants) . ')';
        $conflictRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/whatsapp_links?phone_e164=in.' . rawurlencode($filter)
                . '&verified_at=not.is.null&user_id=neq.' . rawurlencode($userId)
                . '&select=user_id&limit=1'
        );
        if (is_array($conflictRes['body']) && count($conflictRes['body']) > 0) {
            http_response_code(409);
            echo json_encode(['error' => 'Este número já está vinculado a outra conta do FamiCash.']);
            exit;
        }

        $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $expiresIso = gmdate('Y-m-d\TH:i:s\Z', time() + 900);
        $nowIso = gmdate('Y-m-d\TH:i:s\Z');

        supabaseAdminRequest(
            $config,
            'POST',
            '/rest/v1/whatsapp_links?on_conflict=user_id',
            [
                'user_id' => $userId,
                'phone_e164' => $phoneE164,
                'verification_code_hash' => hash('sha256', $code),
                'verification_expires_at' => $expiresIso,
                'enabled' => true,
                'updated_at' => $nowIso,
            ],
            ['Prefer: resolution=merge-duplicates,return=minimal']
        );

        supabaseAdminRequest(
            $config,
            'PATCH',
            '/rest/v1/profiles?id=eq.' . rawurlencode($userId),
            ['phone' => $phoneE164]
        );

        $sendOtpToUser = !empty($input['send_otp_message']);
        $dispatchedViaEvolution = false;
        $dispatchError = null;
        if ($sendOtpToUser) {
            try {
                $firstName = trim((string) explode(' ', trim((string) ($profile['full_name'] ?? 'Usuário')))[0]);
                $otpMsg = "🔐 *FamiCash — Código de Vínculo*\n\n"
                    . "Olá, *{$firstName}*! Seu código para ativar o Assistente FamiCash neste WhatsApp é: *{$code}*\n\n"
                    . "Digite o código no app *OU* responda aqui mesmo:\n*VINCULAR {$code}*";
                evolutionSendWhatsAppText($settings, $instanceName, $phoneE164, $otpMsg);
                $dispatchedViaEvolution = true;
            } catch (Throwable $sendErr) {
                $dispatchError = $sendErr->getMessage();
            }
        }

        $waMessage = urlencode("VINCULAR {$code}");
        $waLink = $botPhone !== ''
            ? "https://wa.me/{$botPhone}?text={$waMessage}"
            : "https://wa.me/?text={$waMessage}";

        $resPayload = $loadStatusPayload();
        $resPayload['code'] = $code;
        $resPayload['expires_at'] = $expiresIso;
        $resPayload['wa_link'] = $waLink;
        $resPayload['dispatched_via_evolution'] = $dispatchedViaEvolution;
        if ($dispatchError !== null) {
            $resPayload['dispatch_warning'] = $dispatchError;
        }

        http_response_code(200);
        echo json_encode($resPayload);
        exit;
    }

    if ($action === 'verify_code_in_app') {
        $code = preg_replace('/\D+/', '', (string) ($input['code'] ?? '')) ?? '';
        if (strlen($code) !== 6) {
            http_response_code(400);
            echo json_encode(['error' => 'Informe o código de 6 dígitos.']);
            exit;
        }

        $nowIso = gmdate('Y-m-d\TH:i:s\Z');
        $linkRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/whatsapp_links?user_id=eq.' . rawurlencode($userId)
                . '&verification_code_hash=eq.' . rawurlencode(hash('sha256', $code))
                . '&verification_expires_at=gt.' . rawurlencode($nowIso)
                . '&select=*&limit=1'
        );
        $row = is_array($linkRes['body'][0] ?? null) ? $linkRes['body'][0] : null;
        if (!$row) {
            http_response_code(400);
            echo json_encode(['error' => 'Código inválido ou expirado. Gere um novo código.']);
            exit;
        }

        $phoneE164 = (string) $row['phone_e164'];
        supabaseAdminRequest(
            $config,
            'PATCH',
            '/rest/v1/whatsapp_links?user_id=eq.' . rawurlencode($userId),
            [
                'verified_at' => $nowIso,
                'consent_accepted_at' => $nowIso,
                'verification_code_hash' => null,
                'verification_expires_at' => null,
                'enabled' => true,
                'updated_at' => $nowIso,
            ]
        );

        try {
            $welcome = "✅ *WhatsApp conectado ao FamiCash!*\n\n"
                . "Você já pode mandar áudios, textos ou fotos de notinhas por aqui.\n"
                . "Exemplo: _\"Gastei 75 no mercado\"_\nComandos: *saldo*, *vencimentos*, *desfazer*, *ajuda*.";
            evolutionSendWhatsAppText($settings, $instanceName, $phoneE164, $welcome);
        } catch (Throwable $ignore) {
            // Não impede confirmação caso Evolution oscile
        }

        http_response_code(200);
        echo json_encode($loadStatusPayload());
        exit;
    }

    if ($action === 'update_preferences') {
        $defaultSpaceType = (($input['default_space_type'] ?? 'personal') === 'group') ? 'group' : 'personal';
        $defaultGroupId = trim((string) ($input['default_group_id'] ?? ''));
        if ($defaultSpaceType === 'personal' || !preg_match('/^[0-9a-f\-]{36}$/i', $defaultGroupId)) {
            $defaultGroupId = null;
            $defaultSpaceType = 'personal';
        }

        $patch = [
            'enabled' => !isset($input['enabled']) ? true : (bool) $input['enabled'],
            'default_space_type' => $defaultSpaceType,
            'default_group_id' => $defaultGroupId,
            'alert_due_bills' => !isset($input['alert_due_bills']) ? true : (bool) $input['alert_due_bills'],
            'alert_thermometer' => !isset($input['alert_thermometer']) ? true : (bool) $input['alert_thermometer'],
            'alert_group_splits' => !isset($input['alert_group_splits']) ? true : (bool) $input['alert_group_splits'],
            'alert_weekly_summary' => !empty($input['alert_weekly_summary']),
            'updated_at' => gmdate('Y-m-d\TH:i:s\Z'),
        ];

        supabaseAdminRequest(
            $config,
            'PATCH',
            '/rest/v1/whatsapp_links?user_id=eq.' . rawurlencode($userId),
            $patch
        );

        http_response_code(200);
        echo json_encode($loadStatusPayload());
        exit;
    }

    if ($action === 'unlink') {
        supabaseAdminRequest(
            $config,
            'DELETE',
            '/rest/v1/whatsapp_links?user_id=eq.' . rawurlencode($userId)
        );
        http_response_code(200);
        echo json_encode($loadStatusPayload());
        exit;
    }

    if ($action === 'send_test_message') {
        if (!checkFileRateLimit('wa_test:' . $userId, 5, 900)) {
            http_response_code(429);
            echo json_encode(['error' => 'Aguarde alguns minutos antes de enviar outro teste.']);
            exit;
        }

        $linkRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/whatsapp_links?user_id=eq.' . rawurlencode($userId)
                . '&verified_at=not.is.null&select=*&limit=1'
        );
        $link = is_array($linkRes['body'][0] ?? null) ? $linkRes['body'][0] : null;
        if (!$link) {
            http_response_code(400);
            echo json_encode(['error' => 'Conecte e verifique seu WhatsApp primeiro antes de testar.']);
            exit;
        }

        $phoneE164 = (string) $link['phone_e164'];
        $defGid = ($link['default_space_type'] === 'group' && !empty($link['default_group_id']))
            ? (string) $link['default_group_id']
            : null;
        $budget = (float) ($profile['monthly_budget_limit'] ?? 0);
        $label = 'Minha Conta';
        if ($defGid) {
            $gRes = supabaseAdminRequest(
                $config,
                'GET',
                '/rest/v1/family_groups?id=eq.' . rawurlencode($defGid) . '&select=name,monthly_budget_limit&limit=1'
            );
            if (is_array($gRes['body'][0] ?? null)) {
                $label = 'Grupo: ' . (string) $gRes['body'][0]['name'];
                $budget = (float) ($gRes['body'][0]['monthly_budget_limit'] ?? 0);
            }
        }
        $summary = buildUserMonthlySummaryText($config, $userId, $defGid, $label, $budget);
        $testMsg = "🤖 *Teste do Assistente FamiCash OK!*\n\n"
            . $summary['text']
            . "\n\nExperimente responder com um gasto, áudio ou foto de cupom! ({$appUrl})";

        evolutionSendWhatsAppText($settings, $instanceName, $phoneE164, $testMsg);
        logWhatsAppAssistantEvent($config, [
            'user_id' => $userId,
            'phone_e164' => $phoneE164,
            'direction' => 'outbound',
            'media_type' => 'text',
            'intent' => 'test_message',
            'reply_preview' => mb_substr($testMsg, 0, 180),
        ]);

        http_response_code(200);
        echo json_encode($loadStatusPayload());
        exit;
    }

    if ($action === 'notify_group_split') {
        $groupId = trim((string) ($input['group_id'] ?? ''));
        $description = trim((string) ($input['description'] ?? 'Despesa do grupo'));
        $amount = round((float) ($input['amount'] ?? 0), 2);
        if (!preg_match('/^[0-9a-f\-]{36}$/i', $groupId) || $amount <= 0) {
            http_response_code(400);
            echo json_encode(['error' => 'Dados inválidos para notificação de rateio.']);
            exit;
        }

        // Confirmar que o usuário participa deste grupo
        $memCheck = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/family_members?group_id=eq.' . rawurlencode($groupId)
                . '&user_id=eq.' . rawurlencode($userId) . '&select=id&limit=1'
        );
        if (empty($memCheck['body'][0]['id'])) {
            http_response_code(403);
            echo json_encode(['error' => 'Sem permissão neste grupo.']);
            exit;
        }

        $grpRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/family_groups?id=eq.' . rawurlencode($groupId) . '&select=name&limit=1'
        );
        $groupName = (string) ($grpRes['body'][0]['name'] ?? 'Grupo FamiCash');
        $payerName = trim((string) ($profile['full_name'] ?? 'Integrante'));

        $coMembersRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/family_members?group_id=eq.' . rawurlencode($groupId)
                . '&user_id=neq.' . rawurlencode($userId) . '&select=user_id'
        );
        $coIds = array_values(array_filter(array_map(fn($r) => (string) ($r['user_id'] ?? ''), is_array($coMembersRes['body']) ? $coMembersRes['body'] : [])));
        $notified = 0;

        if (count($coIds) > 0) {
            $linksRes = supabaseAdminRequest(
                $config,
                'GET',
                '/rest/v1/whatsapp_links?user_id=in.(' . implode(',', $coIds) . ')'
                    . '&verified_at=not.is.null&enabled=eq.true&alert_group_splits=eq.true&select=user_id,phone_e164'
            );
            $links = is_array($linksRes['body']) ? $linksRes['body'] : [];
            $msg = "🤝 *Novo Rateio no Grupo {$groupName}*\n\n"
                . "*{$payerName}* registrou *{$description}* (" . formatBrlAmount($amount) . ").\n"
                . "Veja sua parte e copie o Pix Copia e Cola direto no app:\n{$appUrl}";
            foreach ($links as $lnk) {
                try {
                    evolutionSendWhatsAppText($settings, $instanceName, (string) $lnk['phone_e164'], $msg);
                    $notified++;
                } catch (Throwable $ignore) {
                    // Continua demais participantes
                }
            }
        }

        http_response_code(200);
        echo json_encode(['ok' => true, 'notified' => $notified]);
        exit;
    }

    http_response_code(400);
    echo json_encode(['error' => 'Ação desconhecida.']);
} catch (Throwable $e) {
    error_log('FamiCash whatsapp-assistant error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage() ?: 'Erro no Assistente WhatsApp.']);
}
