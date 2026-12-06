<?php
declare(strict_types=1);

require_once __DIR__ . '/evolution-common.php';
sendCorsHeaders('GET, POST, OPTIONS', true);

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    echo json_encode(['ok' => true]);
    exit;
}

try {
    $config = loadAppConfig();
    $cronTokenExpected = trim((string) ($config['EVOLUTION_CRON_TOKEN'] ?? ''));
    $cronTokenProvided = trim((string) ($_GET['cron_token'] ?? $_POST['cron_token'] ?? ''));

    $authorized = false;
    if ($cronTokenExpected !== '' && $cronTokenProvided !== '' && hash_equals($cronTokenExpected, $cronTokenProvided)) {
        $authorized = true;
    } else {
        requireSuperAdminAuth($config);
        $authorized = true;
    }

    if (!$authorized) {
        http_response_code(401);
        echo json_encode(['error' => 'Não autorizado.']);
        exit;
    }

    $settings = getMergedEvolutionSettings($config);
    $apiUrl = (string) ($settings['api_url'] ?? '');
    $globalKey = (string) ($settings['global_api_key'] ?? '');
    $instToken = (string) ($settings['instance_token'] ?? '');

    if ($apiUrl === '' || ($globalKey === '' && $instToken === '')) {
        http_response_code(400);
        echo json_encode(['error' => 'Evolution API URL ou API Key/Token não configurados.']);
        exit;
    }

    $nowTs = time();
    $nowIso = gmdate('Y-m-d\TH:i:s\Z', $nowTs);
    $campaignsRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/wa_campaigns?status=in.(scheduled,running)&select=*'
    );
    $activeCampaigns = is_array($campaignsRes['body']) ? $campaignsRes['body'] : [];
    $activeById = [];
    foreach ($activeCampaigns as $c) {
        if (is_array($c) && !empty($c['id'])) {
            $activeById[(string) $c['id']] = $c;
        }
    }

    if (count($activeById) === 0) {
        http_response_code(200);
        echo json_encode([
            'ok' => true,
            'processed' => 0,
            'sent' => 0,
            'failed' => 0,
            'nextScheduledFor' => null,
            'updatedDispatches' => [],
            'updatedCampaigns' => [],
            'cooldownRemainingSeconds' => 0,
            'dailyLimitReached' => false,
            'outsideBusinessHours' => false,
        ]);
        exit;
    }

    // Regra anti-ban Meta: operar em horário comercial brasileiro (08h às 21h BRT)
    if (!isWithinBrazilBusinessHours($nowTs)) {
        $nextWindowTs = adjustTimestampToBrazilBusinessHours($nowTs);
        http_response_code(200);
        echo json_encode([
            'ok' => true,
            'processed' => 0,
            'sent' => 0,
            'failed' => 0,
            'nextScheduledFor' => gmdate('Y-m-d\TH:i:s\Z', $nextWindowTs),
            'updatedDispatches' => [],
            'updatedCampaigns' => [],
            'cooldownRemainingSeconds' => max(60, $nextWindowTs - $nowTs),
            'dailyLimitReached' => false,
            'outsideBusinessHours' => true,
        ]);
        exit;
    }

    $campaignIdsParam = '(' . implode(',', array_keys($activeById)) . ')';
    $dueRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/wa_dispatches?campaign_id=in.' . rawurlencode($campaignIdsParam)
            . '&status=eq.queued&scheduled_for=lte.' . rawurlencode($nowIso)
            . '&select=*&order=scheduled_for.asc&limit=1'
    );
    $dueDispatches = is_array($dueRes['body']) ? $dueRes['body'] : [];

    $processed = 0;
    $sent = 0;
    $failed = 0;
    $updatedDispatches = [];
    $updatedCampaigns = [];
    $cooldownRemainingSeconds = 0;
    $dailyLimitReached = false;
    $forcedNextScheduledFor = null;
    $dailyLimit = max(1, (int) ($settings['daily_limit_per_instance'] ?? 60));
    $dayStartUtcIso = getBrazilDayStartUtcIso($nowTs);

    foreach ($dueDispatches as $d) {
        if (!is_array($d) || empty($d['id'])) continue;
        $dispatchId = (string) $d['id'];
        $campaignId = (string) $d['campaign_id'];
        $instanceName = (string) ($d['instance_name'] ?? $settings['default_instance']);
        $phone = (string) ($d['phone'] ?? '');
        $sentMonth = (string) ($d['sent_month'] ?? gmdate('Y-m'));
        $messageText = (string) ($d['message_text'] ?? '');
        $creativeUrl = trim((string) ($d['creative_url'] ?? ''));
        $contactId = (string) ($d['contact_id'] ?? '');

        $effectiveMinDelay = max(90, (int) ($activeById[$campaignId]['min_delay_seconds'] ?? $settings['min_delay_seconds'] ?? 90));
        $effectiveMaxDelay = max($effectiveMinDelay + 60, (int) ($activeById[$campaignId]['max_delay_seconds'] ?? $settings['max_delay_seconds'] ?? 210));

        // Verificar cota diária e cooldown real do último envio pela instância
        $todayRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/wa_dispatches?instance_name=eq.' . rawurlencode($instanceName)
                . '&status=eq.sent&sent_at=gte.' . rawurlencode($dayStartUtcIso)
                . '&select=id,sent_at&order=sent_at.desc&limit=250'
        );
        $todayRows = is_array($todayRes['body']) ? $todayRes['body'] : [];
        $sentToday = count($todayRows);

        if ($sentToday >= $dailyLimit) {
            $dailyLimitReached = true;
            $tomorrowTs = adjustTimestampToBrazilBusinessHours(
                (new DateTimeImmutable('@' . $nowTs))
                    ->setTimezone(new DateTimeZone('America/Sao_Paulo'))
                    ->modify('+1 day')
                    ->setTime(8, 0, 0)
                    ->getTimestamp()
            );
            $forcedNextScheduledFor = gmdate('Y-m-d\TH:i:s\Z', $tomorrowTs);
            break;
        }

        if ($sentToday > 0 && !empty($todayRows[0]['sent_at'])) {
            $lastSentTs = strtotime((string) $todayRows[0]['sent_at']) ?: 0;
            $requiredGap = $effectiveMinDelay;
            if ($sentToday % 10 === 0) {
                $requiredGap = max($requiredGap, 480); // Mínimo 8 min de descanso a cada lote de 10
            }
            $elapsed = $nowTs - $lastSentTs;
            if ($lastSentTs > 0 && $elapsed < $requiredGap) {
                $waitUntilTs = adjustTimestampToBrazilBusinessHours($lastSentTs + $requiredGap);
                $waitUntilIso = gmdate('Y-m-d\TH:i:s\Z', $waitUntilTs);
                supabaseAdminRequest(
                    $config,
                    'PATCH',
                    '/rest/v1/wa_dispatches?id=eq.' . rawurlencode($dispatchId),
                    ['scheduled_for' => $waitUntilIso]
                );
                $cooldownRemainingSeconds = max(1, $waitUntilTs - $nowTs);
                $forcedNextScheduledFor = $waitUntilIso;
                $updatedDispatches[] = [
                    'id' => $dispatchId,
                    'campaign_id' => $campaignId,
                    'contact_id' => $contactId !== '' ? $contactId : null,
                    'phone' => $phone,
                    'status' => 'queued',
                    'scheduled_for' => $waitUntilIso,
                    'sent_at' => null,
                    'sent_month' => $sentMonth,
                    'error_message' => null,
                ];
                break;
            }
        }

        $processed++;

        // Trava extra mensal: garantir que nenhum outro envio 'sent' exista neste mesmo mês
        $otherSentRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/wa_dispatches?phone=eq.' . rawurlencode($phone)
                . '&sent_month=eq.' . rawurlencode($sentMonth)
                . '&status=eq.sent&select=id&limit=1'
        );
        if (is_array($otherSentRes['body']) && count($otherSentRes['body']) > 0) {
            $skipMsg = 'Limite mensal (1/mês) já atingido para este número.';
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/wa_dispatches?id=eq.' . rawurlencode($dispatchId),
                ['status' => 'skipped_monthly_limit', 'error_message' => $skipMsg]
            );
            $updatedDispatches[] = [
                'id' => $dispatchId,
                'campaign_id' => $campaignId,
                'contact_id' => $contactId !== '' ? $contactId : null,
                'phone' => $phone,
                'status' => 'skipped_monthly_limit',
                'scheduled_for' => (string) ($d['scheduled_for'] ?? $nowIso),
                'sent_at' => null,
                'sent_month' => $sentMonth,
                'error_message' => $skipMsg,
            ];
            continue;
        }

        // Garantir campanha em status running
        if (($activeById[$campaignId]['status'] ?? '') === 'scheduled') {
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/wa_campaigns?id=eq.' . rawurlencode($campaignId),
                ['status' => 'running', 'updated_at' => gmdate('Y-m-d\TH:i:s\Z')]
            );
            $activeById[$campaignId]['status'] = 'running';
        }

        // Marcar envio em andamento
        supabaseAdminRequest(
            $config,
            'PATCH',
            '/rest/v1/wa_dispatches?id=eq.' . rawurlencode($dispatchId),
            ['status' => 'sending']
        );

        $keyToUse = $globalKey !== '' ? $globalKey : $instToken;
        if (mb_strtolower($instanceName) === mb_strtolower((string) $settings['default_instance']) && $instToken !== '') {
            $keyToUse = $instToken;
        }

        try {
            $phoneCandidates = buildBrPhoneVariants($phone);
            if (empty($phoneCandidates)) {
                $phoneCandidates = [$phone];
            }
            $sendRes = ['status' => 500, 'body' => null, 'raw' => ''];
            foreach ($phoneCandidates as $candidatePhone) {
                if ($creativeUrl !== '') {
                    $sendRes = evolutionRequest(
                        $apiUrl,
                        $keyToUse,
                        'POST',
                        '/message/sendMedia/' . rawurlencode($instanceName),
                        [
                            'number' => $candidatePhone,
                            'mediatype' => 'image',
                            'mimetype' => str_ends_with(strtolower($creativeUrl), '.png') ? 'image/png' : 'image/jpeg',
                            'caption' => $messageText,
                            'media' => $creativeUrl,
                            'fileName' => basename(parse_url($creativeUrl, PHP_URL_PATH) ?: 'famicash-criativo.jpg'),
                        ],
                        30
                    );
                } else {
                    $sendRes = evolutionRequest(
                        $apiUrl,
                        $keyToUse,
                        'POST',
                        '/message/sendText/' . rawurlencode($instanceName),
                        [
                            'number' => $candidatePhone,
                            'text' => $messageText,
                        ],
                        25
                    );
                }
                if ($sendRes['status'] < 400 || $sendRes['status'] !== 400) {
                    break;
                }
            }

            if ($sendRes['status'] >= 400) {
                throw new RuntimeException(extractEvolutionErrorMessage($sendRes, 'Erro HTTP ' . $sendRes['status'] . ' na Evolution API.'));
            }

            $doneTs = time();
            $doneIso = gmdate('Y-m-d\TH:i:s\Z', $doneTs);
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/wa_dispatches?id=eq.' . rawurlencode($dispatchId),
                ['status' => 'sent', 'sent_at' => $doneIso, 'error_message' => null]
            );
            if ($contactId !== '') {
                supabaseAdminRequest(
                    $config,
                    'PATCH',
                    '/rest/v1/wa_contacts?id=eq.' . rawurlencode($contactId),
                    ['last_sent_at' => $doneIso, 'last_sent_month' => $sentMonth]
                );
            }
            $updatedDispatches[] = [
                'id' => $dispatchId,
                'campaign_id' => $campaignId,
                'contact_id' => $contactId !== '' ? $contactId : null,
                'phone' => $phone,
                'status' => 'sent',
                'scheduled_for' => (string) ($d['scheduled_for'] ?? $doneIso),
                'sent_at' => $doneIso,
                'sent_month' => $sentMonth,
                'error_message' => null,
            ];

            // Espaçar o próximo envio na fila caso esteja próximo demais (anti-rajada Meta)
            $nextQueuedRes = supabaseAdminRequest(
                $config,
                'GET',
                '/rest/v1/wa_dispatches?campaign_id=eq.' . rawurlencode($campaignId)
                    . '&status=eq.queued&select=id,scheduled_for&order=scheduled_for.asc&limit=1'
            );
            if (!empty($nextQueuedRes['body'][0]['id'])) {
                $nextId = (string) $nextQueuedRes['body'][0]['id'];
                $nextExistingTs = strtotime((string) ($nextQueuedRes['body'][0]['scheduled_for'] ?? '')) ?: 0;
                $minSafeTs = $doneTs + $effectiveMinDelay;
                if ($nextExistingTs < $minSafeTs) {
                    $gap = random_int($effectiveMinDelay, $effectiveMaxDelay);
                    if (($sentToday + 1) % 10 === 0) {
                        $gap += random_int(480, 900);
                    }
                    $pacedTs = adjustTimestampToBrazilBusinessHours($doneTs + $gap);
                    $pacedIso = gmdate('Y-m-d\TH:i:s\Z', $pacedTs);
                    supabaseAdminRequest(
                        $config,
                        'PATCH',
                        '/rest/v1/wa_dispatches?id=eq.' . rawurlencode($nextId),
                        ['scheduled_for' => $pacedIso]
                    );
                }
            }

            $sent++;
        } catch (Throwable $sendErr) {
            $errMsg = mb_substr($sendErr->getMessage(), 0, 240);
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/wa_dispatches?id=eq.' . rawurlencode($dispatchId),
                ['status' => 'failed', 'error_message' => $errMsg]
            );
            $updatedDispatches[] = [
                'id' => $dispatchId,
                'campaign_id' => $campaignId,
                'contact_id' => $contactId !== '' ? $contactId : null,
                'phone' => $phone,
                'status' => 'failed',
                'scheduled_for' => (string) ($d['scheduled_for'] ?? $nowIso),
                'sent_at' => null,
                'sent_month' => $sentMonth,
                'error_message' => $errMsg,
            ];
            $failed++;
        }
    }

    // Atualizar contadores e conclusão de campanhas ativas
    foreach (array_keys($activeById) as $cid) {
        if ($processed === 0 && !$dailyLimitReached) {
            continue;
        }
        $allC = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/wa_dispatches?campaign_id=eq.' . rawurlencode($cid) . '&select=status'
        );
        if ($allC['status'] === 200 && is_array($allC['body'])) {
            $sentC = 0;
            $failedC = 0;
            $queuedC = 0;
            foreach ($allC['body'] as $row) {
                $st = (string) ($row['status'] ?? '');
                if ($st === 'sent') $sentC++;
                elseif ($st === 'failed') $failedC++;
                elseif ($st === 'queued' || $st === 'sending') $queuedC++;
            }
            $campPatch = [
                'sent_count' => $sentC,
                'failed_count' => $failedC,
                'updated_at' => gmdate('Y-m-d\TH:i:s\Z'),
            ];
            $finalStatus = (string) ($activeById[$cid]['status'] ?? 'running');
            if ($queuedC === 0) {
                $campPatch['status'] = 'completed';
                $finalStatus = 'completed';
            }
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/wa_campaigns?id=eq.' . rawurlencode($cid),
                $campPatch
            );
            $updatedCampaigns[] = [
                'id' => $cid,
                'status' => $finalStatus,
                'sent_count' => $sentC,
                'failed_count' => $failedC,
            ];
        }
    }

    // Descobrir próximo horário agendado
    $nextScheduledFor = $forcedNextScheduledFor;
    if ($nextScheduledFor === null) {
        $nextRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/wa_dispatches?campaign_id=in.' . rawurlencode($campaignIdsParam)
                . '&status=eq.queued&select=scheduled_for&order=scheduled_for.asc&limit=1'
        );
        $nextScheduledFor = is_array($nextRes['body'][0] ?? null)
            ? ($nextRes['body'][0]['scheduled_for'] ?? null)
            : null;
    }

    http_response_code(200);
    echo json_encode([
        'ok' => true,
        'processed' => $processed,
        'sent' => $sent,
        'failed' => $failed,
        'nextScheduledFor' => $nextScheduledFor,
        'updatedDispatches' => $updatedDispatches,
        'updatedCampaigns' => $updatedCampaigns,
        'cooldownRemainingSeconds' => $cooldownRemainingSeconds,
        'dailyLimitReached' => $dailyLimitReached,
        'outsideBusinessHours' => false,
    ]);
} catch (Throwable $e) {
    error_log('FamiCash evolution-worker error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage() ?: 'Erro no worker de envios WhatsApp.']);
}
