<?php
declare(strict_types=1);

require_once __DIR__ . '/evolution-common.php';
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
    $auth = requireSuperAdminAuth($config);

    $rawBody = file_get_contents('php://input');
    $input = json_decode($rawBody ?: '{}', true);
    if (!is_array($input)) {
        http_response_code(400);
        echo json_encode(['error' => 'Payload JSON inválido.']);
        exit;
    }

    $action = trim((string) ($input['action'] ?? 'get_overview'));
    $settings = getMergedEvolutionSettings($config);
    $appUrl = rtrim((string) ($config['APP_URL'] ?? 'https://famicash.lynxems.com.br'), '/');

    if ($action === 'save_settings') {
        $apiUrl = rtrim(trim((string) ($input['api_url'] ?? '')), '/');
        $defaultInst = trim((string) ($input['default_instance'] ?? 'Suporte Lynx')) ?: 'Suporte Lynx';
        $displayName = trim((string) ($input['default_display_name'] ?? 'Lynx EMS Sistema')) ?: 'Lynx EMS Sistema';
        $minDelay = max(60, (int) ($input['min_delay_seconds'] ?? 90));
        $maxDelay = max($minDelay, min(900, (int) ($input['max_delay_seconds'] ?? 210)));
        $dailyLimit = max(1, min(200, (int) ($input['daily_limit_per_instance'] ?? 60)));

        $aliases = is_array($settings['instance_aliases'] ?? null) ? $settings['instance_aliases'] : [];
        $aliases[$defaultInst] = $displayName;
        $assistantInstance = trim((string) ($input['assistant_instance'] ?? ''));
        $assistantPhone = normalizeWhatsappPhone((string) ($input['assistant_phone'] ?? ''));

        $patch = [
            'id' => 'default',
            'api_url' => $apiUrl,
            'default_instance' => $defaultInst,
            'assistant_instance' => $assistantInstance !== '' ? $assistantInstance : null,
            'assistant_phone' => $assistantPhone !== '' ? $assistantPhone : null,
            'instance_aliases' => $aliases,
            'min_delay_seconds' => $minDelay,
            'max_delay_seconds' => $maxDelay,
            'daily_limit_per_instance' => $dailyLimit,
            'updated_at' => gmdate('Y-m-d\TH:i:s\Z'),
        ];

        $newGlobalKey = trim((string) ($input['global_api_key'] ?? ''));
        if ($newGlobalKey !== '') {
            $patch['global_api_key'] = $newGlobalKey;
        }
        $newInstToken = trim((string) ($input['instance_token'] ?? ''));
        if ($newInstToken !== '') {
            $patch['instance_token'] = $newInstToken;
        }

        $res = supabaseAdminRequest(
            $config,
            'POST',
            '/rest/v1/wa_settings?on_conflict=id',
            $patch,
            ['Prefer: resolution=merge-duplicates,return=minimal']
        );
        if ($res['status'] >= 400) {
            throw new RuntimeException('Não foi possível salvar as configurações da Evolution API.');
        }

        http_response_code(200);
        echo json_encode(['ok' => true]);
        exit;
    }

    if ($action === 'sync_contacts') {
        $apiUrl = (string) ($settings['api_url'] ?? '');
        $globalKey = (string) ($settings['global_api_key'] ?? '');
        $defaultInst = (string) ($settings['default_instance'] ?? 'Suporte Lynx');
        $instToken = (string) ($settings['instance_token'] ?? '');

        if ($apiUrl === '') {
            http_response_code(400);
            echo json_encode([
                'error' => 'Informe a URL do servidor Evolution API antes de sincronizar os contatos.',
            ]);
            exit;
        }

        $instances = [];
        $instanceTokens = [];

        if ($globalKey !== '') {
            $instRes = evolutionRequest($apiUrl, $globalKey, 'GET', '/instance/fetchInstances');
            if ($instRes['status'] >= 200 && $instRes['status'] < 300 && is_array($instRes['body'])) {
                foreach ($instRes['body'] as $item) {
                    if (!is_array($item)) continue;
                    $instObj = is_array($item['instance'] ?? null) ? $item['instance'] : $item;
                    $name = trim((string) ($instObj['instanceName'] ?? $instObj['name'] ?? ''));
                    if ($name === '') continue;
                    $instances[$name] = [
                        'name' => $name,
                        'displayName' => resolveInstanceDisplayName($name, $settings),
                        'status' => (string) ($instObj['connectionStatus'] ?? $instObj['status'] ?? 'unknown'),
                        'token' => (string) ($instObj['token'] ?? $item['hash'] ?? $globalKey),
                    ];
                    $instanceTokens[$name] = (string) ($instObj['token'] ?? $globalKey);
                }
            }
        }

        if (!isset($instances[$defaultInst])) {
            $instances[$defaultInst] = [
                'name' => $defaultInst,
                'displayName' => resolveInstanceDisplayName($defaultInst, $settings),
                'status' => $instToken !== '' ? 'configured' : 'unknown',
                'token' => $instToken !== '' ? $instToken : $globalKey,
            ];
            if ($instToken !== '') {
                $instanceTokens[$defaultInst] = $instToken;
            }
        } elseif ($instToken !== '') {
            $instanceTokens[$defaultInst] = $instToken;
        }

        $totalSynced = 0;
        $instanceReports = [];

        foreach ($instances as $instName => $instMeta) {
            $keyToUse = $globalKey !== '' ? $globalKey : ($instanceTokens[$instName] ?? $instToken);
            if ($keyToUse === '') {
                $instanceReports[] = [
                    'name' => $instName,
                    'displayName' => $instMeta['displayName'],
                    'synced' => 0,
                    'error' => 'Sem token/API Key para esta instância',
                ];
                continue;
            }

            $cRes = evolutionRequest(
                $apiUrl,
                $keyToUse,
                'POST',
                '/chat/findContacts/' . rawurlencode($instName),
                ['where' => new stdClass()]
            );
            if ($cRes['status'] >= 400) {
                $cRes = evolutionRequest(
                    $apiUrl,
                    $keyToUse,
                    'GET',
                    '/chat/findContacts/' . rawurlencode($instName)
                );
            }

            if ($cRes['status'] >= 400 || !is_array($cRes['body'])) {
                $instanceReports[] = [
                    'name' => $instName,
                    'displayName' => $instMeta['displayName'],
                    'synced' => 0,
                    'error' => extractAsaasErrorMessage($cRes, 'Falha ao buscar contatos na Evolution API.'),
                ];
                continue;
            }

            $rawList = is_array($cRes['body']['contacts'] ?? null)
                ? $cRes['body']['contacts']
                : $cRes['body'];

            $dedupByPhone = [];
            $nowIso = gmdate('Y-m-d\TH:i:s\Z');
            foreach ($rawList as $c) {
                if (!is_array($c)) continue;
                $jid = trim((string) ($c['remoteJid'] ?? $c['id'] ?? ''));
                if (str_contains($jid, '@g.us') || str_contains($jid, 'status@broadcast') || str_contains($jid, '@lid')) {
                    continue;
                }
                $phone = normalizeWhatsappPhone($jid !== '' ? $jid : (string) ($c['phone'] ?? ''));
                if ($phone === '') continue;

                $name = trim((string) ($c['pushName'] ?? $c['name'] ?? $c['verifiedName'] ?? ''));
                $pic = trim((string) ($c['profilePicUrl'] ?? ''));
                if (!isset($dedupByPhone[$phone]) || ($dedupByPhone[$phone]['contact_name'] === '' && $name !== '')) {
                    $dedupByPhone[$phone] = [
                        'instance_name' => $instName,
                        'phone' => $phone,
                        'remote_jid' => $jid !== '' ? $jid : ($phone . '@s.whatsapp.net'),
                        'contact_name' => mb_substr($name, 0, 120),
                        'profile_pic_url' => $pic !== '' ? $pic : null,
                        'synced_at' => $nowIso,
                    ];
                }
            }

            $rows = array_values($dedupByPhone);
            $chunks = array_chunk($rows, 200);
            foreach ($chunks as $chunk) {
                supabaseAdminRequest(
                    $config,
                    'POST',
                    '/rest/v1/wa_contacts?on_conflict=instance_name,phone',
                    $chunk,
                    ['Prefer: resolution=merge-duplicates,return=minimal']
                );
            }

            $countInst = count($rows);
            $totalSynced += $countInst;
            $instanceReports[] = [
                'name' => $instName,
                'displayName' => $instMeta['displayName'],
                'synced' => $countInst,
                'status' => $instMeta['status'],
            ];
        }

        http_response_code(200);
        echo json_encode([
            'ok' => true,
            'totalSynced' => $totalSynced,
            'instances' => $instanceReports,
        ]);
        exit;
    }

    if ($action === 'toggle_optout') {
        $contactId = trim((string) ($input['contactId'] ?? ''));
        $optedOut = (bool) ($input['optedOut'] ?? true);
        if (!preg_match('/^[0-9a-f\-]{36}$/i', $contactId)) {
            http_response_code(400);
            echo json_encode(['error' => 'Contato inválido.']);
            exit;
        }
        supabaseAdminRequest(
            $config,
            'PATCH',
            '/rest/v1/wa_contacts?id=eq.' . rawurlencode($contactId),
            ['opted_out' => $optedOut]
        );
        http_response_code(200);
        echo json_encode(['ok' => true]);
        exit;
    }

    if ($action === 'create_campaign') {
        $name = mb_substr(trim((string) ($input['name'] ?? 'Campanha FamiCash')), 0, 90) ?: 'Campanha FamiCash';
        $creativePath = trim((string) ($input['creativePath'] ?? ''));
        $customCreativeUrl = trim((string) ($input['customCreativeUrl'] ?? ''));
        $sendInstance = trim((string) ($input['sendInstance'] ?? ''));
        $scheduledAtRaw = trim((string) ($input['scheduledAt'] ?? ''));
        $includeOptOut = isset($input['includeOptOutFooter']) ? (bool) $input['includeOptOutFooter'] : true;
        $minDelay = max(60, (int) ($input['minDelaySeconds'] ?? $settings['min_delay_seconds'] ?? 90));
        $maxDelay = max($minDelay, min(900, (int) ($input['maxDelaySeconds'] ?? $settings['max_delay_seconds'] ?? 210)));

        $contactIds = is_array($input['contactIds'] ?? null) ? $input['contactIds'] : [];
        if (count($contactIds) === 0) {
            http_response_code(400);
            echo json_encode(['error' => 'Selecione ao menos um contato para programar os envios.']);
            exit;
        }

        $startTs = $scheduledAtRaw !== '' ? strtotime($scheduledAtRaw) : time();
        if (!$startTs || $startTs < time() - 300) {
            $startTs = time();
        }
        $sentMonth = gmdate('Y-m', $startTs);

        // Buscar contatos selecionados
        $cleanIds = array_values(array_filter(array_map('strval', $contactIds), static fn($id) => preg_match('/^[0-9a-f\-]{36}$/i', $id) === 1));
        if (count($cleanIds) === 0) {
            http_response_code(400);
            echo json_encode(['error' => 'Nenhum ID de contato válido informado.']);
            exit;
        }

        $idBatches = array_chunk($cleanIds, 100);
        $selectedContacts = [];
        foreach ($idBatches as $batch) {
            $inFilter = '(' . implode(',', $batch) . ')';
            $cRes = supabaseAdminRequest(
                $config,
                'GET',
                '/rest/v1/wa_contacts?id=in.' . rawurlencode($inFilter) . '&select=*'
            );
            if ($cRes['status'] === 200 && is_array($cRes['body'])) {
                foreach ($cRes['body'] as $row) {
                    if (is_array($row)) $selectedContacts[] = $row;
                }
            }
        }

        // Buscar todos os telefones já disparados/na fila no mês YYYY-MM para garantir limite mensal de 1 msg/número
        $lockedRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/wa_dispatches?sent_month=eq.' . rawurlencode($sentMonth)
                . '&status=in.(queued,sending,sent)&select=phone&limit=10000'
        );
        $lockedPhones = [];
        if ($lockedRes['status'] === 200 && is_array($lockedRes['body'])) {
            foreach ($lockedRes['body'] as $lr) {
                if (!empty($lr['phone'])) {
                    $lockedPhones[(string) $lr['phone']] = true;
                }
            }
        }

        $creativeFullUrl = '';
        if ($customCreativeUrl !== '') {
            $creativeFullUrl = $customCreativeUrl;
        } elseif ($creativePath !== '') {
            $creativeFullUrl = $appUrl . '/' . ltrim($creativePath, '/');
        }

        $queuedItems = [];
        $skippedMonthly = 0;
        $skippedOptOut = 0;
        $cursorTs = adjustTimestampToBrazilBusinessHours($startTs);
        $seed = random_int(1, 5000);

        foreach ($selectedContacts as $contact) {
            $phone = normalizeWhatsappPhone((string) ($contact['phone'] ?? ''));
            if ($phone === '') continue;
            if (!empty($contact['opted_out'])) {
                $skippedOptOut++;
                continue;
            }
            if (isset($lockedPhones[$phone])) {
                $skippedMonthly++;
                continue;
            }
            // Marcar imediatamente em memória para nunca duplicar o mesmo telefone entre múltiplas instâncias no mesmo lote
            $lockedPhones[$phone] = true;

            if (count($queuedItems) > 0) {
                $cursorTs += random_int($minDelay, $maxDelay);
                if (count($queuedItems) % 10 === 0) {
                    // Pausa automática Meta anti-ban (8 a 15 min a cada 10 mensagens)
                    $cursorTs += random_int(480, 900);
                }
                $cursorTs = adjustTimestampToBrazilBusinessHours($cursorTs);
            }

            $code = generateTrackingCode();
            $trackingUrl = $appUrl . '/r/' . $code;
            $msgText = buildUniqueFamiCashMessage(
                (string) ($contact['contact_name'] ?? ''),
                $trackingUrl,
                $seed + count($queuedItems),
                $includeOptOut
            );

            $instToUse = $sendInstance !== '' ? $sendInstance : (string) ($contact['instance_name'] ?? $settings['default_instance']);

            $queuedItems[] = [
                'contact_id' => (string) $contact['id'],
                'instance_name' => $instToUse,
                'phone' => $phone,
                'contact_name' => (string) ($contact['contact_name'] ?? ''),
                'sent_month' => $sentMonth,
                'tracking_code' => $code,
                'message_text' => $msgText,
                'creative_url' => $creativeFullUrl !== '' ? $creativeFullUrl : null,
                'status' => 'queued',
                'scheduled_for' => gmdate('Y-m-d\TH:i:s\Z', $cursorTs),
            ];
        }

        if (count($queuedItems) === 0) {
            http_response_code(400);
            echo json_encode([
                'error' => "Nenhum contato elegível: {$skippedMonthly} já receberam/têm envio neste mês ({$sentMonth}) e {$skippedOptOut} optaram por não receber.",
            ]);
            exit;
        }

        $campCreate = supabaseAdminRequest(
            $config,
            'POST',
            '/rest/v1/wa_campaigns',
            [
                'name' => $name,
                'status' => 'scheduled',
                'send_instance' => $sendInstance !== '' ? $sendInstance : null,
                'creative_path' => $creativeFullUrl !== '' ? $creativeFullUrl : null,
                'min_delay_seconds' => $minDelay,
                'max_delay_seconds' => $maxDelay,
                'include_optout_footer' => $includeOptOut,
                'scheduled_at' => gmdate('Y-m-d\TH:i:s\Z', $startTs),
                'total_targets' => count($queuedItems),
                'created_by' => $auth['userId'],
            ],
            ['Prefer: return=representation']
        );

        if ($campCreate['status'] >= 400 || empty($campCreate['body'][0]['id'])) {
            throw new RuntimeException('Não foi possível criar a campanha WhatsApp.');
        }

        $campaign = $campCreate['body'][0];
        $campaignId = (string) $campaign['id'];

        $dispatchesPayload = array_map(static function (array $row) use ($campaignId) {
            $row['campaign_id'] = $campaignId;
            return $row;
        }, $queuedItems);

        foreach (array_chunk($dispatchesPayload, 200) as $batch) {
            $ins = supabaseAdminRequest(
                $config,
                'POST',
                '/rest/v1/wa_dispatches',
                $batch,
                ['Prefer: return=minimal']
            );
            if ($ins['status'] >= 400) {
                throw new RuntimeException('Erro ao enfileirar alguns contatos (verifique bloqueio mensal).');
            }
        }

        http_response_code(200);
        echo json_encode([
            'ok' => true,
            'campaign' => $campaign,
            'queuedCount' => count($queuedItems),
            'skippedMonthly' => $skippedMonthly,
            'skippedOptOut' => $skippedOptOut,
            'sentMonth' => $sentMonth,
        ]);
        exit;
    }

    if ($action === 'campaign_action') {
        $campaignId = trim((string) ($input['campaignId'] ?? ''));
        $op = trim((string) ($input['op'] ?? ''));
        if (!preg_match('/^[0-9a-f\-]{36}$/i', $campaignId) || !in_array($op, ['pause', 'resume', 'cancel'], true)) {
            http_response_code(400);
            echo json_encode(['error' => 'Campanha ou operação inválida.']);
            exit;
        }

        if ($op === 'pause') {
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/wa_campaigns?id=eq.' . rawurlencode($campaignId),
                ['status' => 'paused', 'updated_at' => gmdate('Y-m-d\TH:i:s\Z')]
            );
        } elseif ($op === 'cancel') {
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/wa_campaigns?id=eq.' . rawurlencode($campaignId),
                ['status' => 'canceled', 'updated_at' => gmdate('Y-m-d\TH:i:s\Z')]
            );
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/wa_dispatches?campaign_id=eq.' . rawurlencode($campaignId) . '&status=eq.queued',
                ['status' => 'canceled']
            );
        } elseif ($op === 'resume') {
            $campMetaRes = supabaseAdminRequest(
                $config,
                'GET',
                '/rest/v1/wa_campaigns?id=eq.' . rawurlencode($campaignId) . '&select=min_delay_seconds&limit=1'
            );
            $campMinDelay = max(90, (int) ($campMetaRes['body'][0]['min_delay_seconds'] ?? 90));

            $lastSentRes = supabaseAdminRequest(
                $config,
                'GET',
                '/rest/v1/wa_dispatches?status=eq.sent&select=sent_at&order=sent_at.desc&limit=1'
            );
            $lastSentTs = !empty($lastSentRes['body'][0]['sent_at'])
                ? (strtotime((string) $lastSentRes['body'][0]['sent_at']) ?: 0)
                : 0;
            $safeResumeTs = adjustTimestampToBrazilBusinessHours(max(time() + 10, $lastSentTs + $campMinDelay));

            $firstQueuedRes = supabaseAdminRequest(
                $config,
                'GET',
                '/rest/v1/wa_dispatches?campaign_id=eq.' . rawurlencode($campaignId)
                    . '&status=eq.queued&select=id,scheduled_for&order=scheduled_for.asc&limit=1'
            );
            if (!empty($firstQueuedRes['body'][0]['id'])) {
                $firstId = (string) $firstQueuedRes['body'][0]['id'];
                $firstTs = strtotime((string) ($firstQueuedRes['body'][0]['scheduled_for'] ?? '')) ?: 0;
                if ($firstTs < $safeResumeTs) {
                    supabaseAdminRequest(
                        $config,
                        'PATCH',
                        '/rest/v1/wa_dispatches?id=eq.' . rawurlencode($firstId),
                        ['scheduled_for' => gmdate('Y-m-d\TH:i:s\Z', $safeResumeTs)]
                    );
                }
            }

            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/wa_campaigns?id=eq.' . rawurlencode($campaignId),
                ['status' => 'running', 'updated_at' => gmdate('Y-m-d\TH:i:s\Z')]
            );
        }

        http_response_code(200);
        echo json_encode(['ok' => true]);
        exit;
    }

    if ($action === 'queue_action') {
        $op = trim((string) ($input['op'] ?? ''));
        if (!in_array($op, ['pause_all', 'resume_all', 'stop_all'], true)) {
            http_response_code(400);
            echo json_encode(['error' => 'Operação de fila inválida.']);
            exit;
        }

        $nowIso = gmdate('Y-m-d\TH:i:s\Z');
        if ($op === 'pause_all') {
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/wa_campaigns?status=in.(scheduled,running)',
                ['status' => 'paused', 'updated_at' => $nowIso]
            );
            http_response_code(200);
            echo json_encode(['ok' => true, 'op' => 'pause_all']);
            exit;
        }

        if ($op === 'resume_all') {
            $pausedRes = supabaseAdminRequest(
                $config,
                'GET',
                '/rest/v1/wa_campaigns?status=eq.paused&select=id,min_delay_seconds'
            );
            $pausedCampaigns = is_array($pausedRes['body']) ? $pausedRes['body'] : [];

            $lastSentRes = supabaseAdminRequest(
                $config,
                'GET',
                '/rest/v1/wa_dispatches?status=eq.sent&select=sent_at&order=sent_at.desc&limit=1'
            );
            $lastSentTs = !empty($lastSentRes['body'][0]['sent_at'])
                ? (strtotime((string) $lastSentRes['body'][0]['sent_at']) ?: 0)
                : 0;

            foreach ($pausedCampaigns as $pc) {
                if (!is_array($pc) || empty($pc['id'])) continue;
                $cid = (string) $pc['id'];
                $cMinDelay = max(90, (int) ($pc['min_delay_seconds'] ?? 90));
                $safeResumeTs = adjustTimestampToBrazilBusinessHours(max(time() + 10, $lastSentTs + $cMinDelay));

                $firstQueuedRes = supabaseAdminRequest(
                    $config,
                    'GET',
                    '/rest/v1/wa_dispatches?campaign_id=eq.' . rawurlencode($cid)
                        . '&status=eq.queued&select=id,scheduled_for&order=scheduled_for.asc&limit=1'
                );
                if (!empty($firstQueuedRes['body'][0]['id'])) {
                    $firstId = (string) $firstQueuedRes['body'][0]['id'];
                    $firstTs = strtotime((string) ($firstQueuedRes['body'][0]['scheduled_for'] ?? '')) ?: 0;
                    if ($firstTs < $safeResumeTs) {
                        supabaseAdminRequest(
                            $config,
                            'PATCH',
                            '/rest/v1/wa_dispatches?id=eq.' . rawurlencode($firstId),
                            ['scheduled_for' => gmdate('Y-m-d\TH:i:s\Z', $safeResumeTs)]
                        );
                    }
                }
            }

            if (count($pausedCampaigns) > 0) {
                supabaseAdminRequest(
                    $config,
                    'PATCH',
                    '/rest/v1/wa_campaigns?status=eq.paused',
                    ['status' => 'running', 'updated_at' => $nowIso]
                );
            }

            http_response_code(200);
            echo json_encode(['ok' => true, 'op' => 'resume_all']);
            exit;
        }

        // stop_all
        $activeRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/wa_campaigns?status=in.(scheduled,running,paused)&select=id'
        );
        $canceledCampaignIds = [];
        if ($activeRes['status'] === 200 && is_array($activeRes['body'])) {
            foreach ($activeRes['body'] as $row) {
                if (is_array($row) && !empty($row['id'])) {
                    $canceledCampaignIds[] = (string) $row['id'];
                }
            }
        }

        supabaseAdminRequest(
            $config,
            'PATCH',
            '/rest/v1/wa_campaigns?status=in.(scheduled,running,paused)',
            ['status' => 'canceled', 'updated_at' => $nowIso]
        );
        supabaseAdminRequest(
            $config,
            'PATCH',
            '/rest/v1/wa_dispatches?status=in.(queued,sending)',
            ['status' => 'canceled']
        );

        http_response_code(200);
        echo json_encode([
            'ok' => true,
            'op' => 'stop_all',
            'canceledCampaignIds' => $canceledCampaignIds,
        ]);
        exit;
    }

    // Default: get_overview
    $currentMonth = gmdate('Y-m');
    $contactsRes = supabaseAdminRequest($config, 'GET', '/rest/v1/wa_contacts?select=*&order=synced_at.desc&limit=5000');
    $campaignsRes = supabaseAdminRequest($config, 'GET', '/rest/v1/wa_campaigns?select=*&order=created_at.desc&limit=50');
    $dispatchesRes = supabaseAdminRequest($config, 'GET', '/rest/v1/wa_dispatches?select=*&order=created_at.desc&limit=1000');
    $profilesRes = supabaseAdminRequest($config, 'GET', '/rest/v1/profiles?select=id,full_name,email,plan_tier,plan_status,plan_expires_at');
    $groupsRes = supabaseAdminRequest($config, 'GET', '/rest/v1/family_groups?space_kind=eq.group&select=id,owner_id,plan_tier,plan_status,plan_expires_at');
    $lockedMonthRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/wa_dispatches?sent_month=eq.' . rawurlencode($currentMonth) . '&status=in.(queued,sending,sent)&select=phone&limit=5000'
    );

    $profileById = [];
    if (is_array($profilesRes['body'])) {
        foreach ($profilesRes['body'] as $p) {
            if (is_array($p) && !empty($p['id'])) {
                $profileById[(string) $p['id']] = $p;
            }
        }
    }

    $paidGroupByOwner = [];
    if (is_array($groupsRes['body'])) {
        foreach ($groupsRes['body'] as $g) {
            if (!is_array($g)) continue;
            $gTier = (string) ($g['plan_tier'] ?? 'free');
            $gStatus = (string) ($g['plan_status'] ?? 'active');
            $gExp = (string) ($g['plan_expires_at'] ?? '');
            $active = $gTier !== 'free' && in_array($gStatus, ['active', 'canceled'], true) && ($gExp === '' || strtotime($gExp) > time());
            if ($active && !empty($g['owner_id'])) {
                $paidGroupByOwner[(string) $g['owner_id']] = $gTier;
            }
        }
    }

    $lockedPhonesMap = [];
    if (is_array($lockedMonthRes['body'])) {
        foreach ($lockedMonthRes['body'] as $lp) {
            if (!empty($lp['phone'])) $lockedPhonesMap[(string) $lp['phone']] = true;
        }
    }

    $contacts = [];
    $instancesMap = [];
    if (is_array($contactsRes['body'])) {
        foreach ($contactsRes['body'] as $c) {
            if (!is_array($c)) continue;
            $instName = (string) ($c['instance_name'] ?? '');
            $phone = (string) ($c['phone'] ?? '');
            if ($instName !== '' && !isset($instancesMap[$instName])) {
                $instancesMap[$instName] = [
                    'name' => $instName,
                    'displayName' => resolveInstanceDisplayName($instName, $settings),
                    'contactCount' => 0,
                ];
            }
            if ($instName !== '') {
                $instancesMap[$instName]['contactCount']++;
            }
            $c['instance_display_name'] = resolveInstanceDisplayName($instName, $settings);
            $c['blocked_current_month'] = isset($lockedPhonesMap[$phone]) || ($c['last_sent_month'] ?? '') === $currentMonth;
            $contacts[] = $c;
        }
    }

    // Garantir que a instância configurada apareça mesmo antes da primeira sincronização
    $defInst = (string) ($settings['default_instance'] ?? 'Suporte Lynx');
    if (!isset($instancesMap[$defInst])) {
        $instancesMap[$defInst] = [
            'name' => $defInst,
            'displayName' => resolveInstanceDisplayName($defInst, $settings),
            'contactCount' => 0,
        ];
    }

    $dispatches = [];
    if (is_array($dispatchesRes['body'])) {
        foreach ($dispatchesRes['body'] as $d) {
            if (!is_array($d)) continue;
            $d['instance_display_name'] = resolveInstanceDisplayName((string) ($d['instance_name'] ?? ''), $settings);
            $regId = (string) ($d['registered_user_id'] ?? '');
            $regStage = 'none';
            $regUser = null;
            if ($regId !== '' && isset($profileById[$regId])) {
                $p = $profileById[$regId];
                $pExp = (string) ($p['plan_expires_at'] ?? '');
                $isPaidPro = ($p['plan_tier'] ?? 'free') === 'pro'
                    && in_array((string) ($p['plan_status'] ?? 'active'), ['active', 'canceled'], true)
                    && ($pExp === '' || strtotime($pExp) > time());
                $hasPaidGroup = isset($paidGroupByOwner[$regId]);
                $regStage = ($isPaidPro || $hasPaidGroup) ? 'paid' : 'free';
                $regUser = [
                    'full_name' => (string) ($p['full_name'] ?? ''),
                    'email' => (string) ($p['email'] ?? ''),
                    'plan_tier' => (string) ($p['plan_tier'] ?? 'free'),
                    'group_plan_tier' => $paidGroupByOwner[$regId] ?? null,
                ];
            }
            $d['funnel_stage'] = $regStage !== 'none'
                ? $regStage
                : ((int) ($d['click_count'] ?? 0) > 0 ? 'clicked' : (string) ($d['status'] ?? 'queued'));
            $d['registered_user'] = $regUser;
            $dispatches[] = $d;
        }
    }

    $cronToken = trim((string) ($config['EVOLUTION_CRON_TOKEN'] ?? ''));

    $verifiedAssistantUsers = 0;
    try {
        $linksRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/whatsapp_links?verified_at=not.is.null&select=user_id'
        );
        if (is_array($linksRes['body'])) {
            $verifiedAssistantUsers = count($linksRes['body']);
        }
    } catch (Throwable $ignore) {
        $verifiedAssistantUsers = 0;
    }

    http_response_code(200);
    echo json_encode([
        'ok' => true,
        'currentMonth' => $currentMonth,
        'settings' => [
            'api_url' => (string) ($settings['api_url'] ?? ''),
            'has_global_api_key' => (string) ($settings['global_api_key'] ?? '') !== '',
            'default_instance' => $defInst,
            'assistant_instance' => (string) ($settings['assistant_instance'] ?? ''),
            'assistant_phone' => (string) ($settings['assistant_phone'] ?? ''),
            'default_display_name' => resolveInstanceDisplayName($defInst, $settings),
            'has_instance_token' => (string) ($settings['instance_token'] ?? '') !== '',
            'min_delay_seconds' => (int) ($settings['min_delay_seconds'] ?? 18),
            'max_delay_seconds' => (int) ($settings['max_delay_seconds'] ?? 138),
            'daily_limit_per_instance' => (int) ($settings['daily_limit_per_instance'] ?? 120),
            'cron_url_hint' => $cronToken !== '' ? ($appUrl . '/api/evolution-worker.php?cron_token=' . $cronToken) : null,
            'alerts_cron_url_hint' => $cronToken !== '' ? ($appUrl . '/api/whatsapp-alerts-worker.php?cron_token=' . $cronToken) : null,
        ],
        'verified_assistant_users' => $verifiedAssistantUsers,
        'instances' => array_values($instancesMap),
        'contacts' => $contacts,
        'campaigns' => is_array($campaignsRes['body']) ? $campaignsRes['body'] : [],
        'dispatches' => $dispatches,
    ]);
} catch (Throwable $e) {
    error_log('FamiCash evolution-admin error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage() ?: 'Erro no gerenciamento WhatsApp.']);
}
