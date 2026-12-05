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

    $nowIso = gmdate('Y-m-d\TH:i:s\Z');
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
        ]);
        exit;
    }

    $campaignIdsParam = '(' . implode(',', array_keys($activeById)) . ')';
    $dueRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/wa_dispatches?campaign_id=in.' . rawurlencode($campaignIdsParam)
            . '&status=eq.queued&scheduled_for=lte.' . rawurlencode($nowIso)
            . '&select=*&order=scheduled_for.asc&limit=3'
    );
    $dueDispatches = is_array($dueRes['body']) ? $dueRes['body'] : [];

    $processed = 0;
    $sent = 0;
    $failed = 0;

    foreach ($dueDispatches as $d) {
        if (!is_array($d) || empty($d['id'])) continue;
        $processed++;
        $dispatchId = (string) $d['id'];
        $campaignId = (string) $d['campaign_id'];
        $instanceName = (string) ($d['instance_name'] ?? $settings['default_instance']);
        $phone = (string) ($d['phone'] ?? '');
        $sentMonth = (string) ($d['sent_month'] ?? gmdate('Y-m'));
        $messageText = (string) ($d['message_text'] ?? '');
        $creativeUrl = trim((string) ($d['creative_url'] ?? ''));
        $contactId = (string) ($d['contact_id'] ?? '');

        // Trava extra mensal: garantir que nenhum outro envio 'sent' exista neste mesmo mês
        $otherSentRes = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/wa_dispatches?phone=eq.' . rawurlencode($phone)
                . '&sent_month=eq.' . rawurlencode($sentMonth)
                . '&status=eq.sent&select=id&limit=1'
        );
        if (is_array($otherSentRes['body']) && count($otherSentRes['body']) > 0) {
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/wa_dispatches?id=eq.' . rawurlencode($dispatchId),
                ['status' => 'skipped_monthly_limit', 'error_message' => 'Limite mensal (1/mês) já atingido para este número.']
            );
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
            if ($creativeUrl !== '') {
                $sendRes = evolutionRequest(
                    $apiUrl,
                    $keyToUse,
                    'POST',
                    '/message/sendMedia/' . rawurlencode($instanceName),
                    [
                        'number' => $phone,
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
                        'number' => $phone,
                        'text' => $messageText,
                    ],
                    25
                );
            }

            if ($sendRes['status'] >= 400) {
                throw new RuntimeException(extractAsaasErrorMessage($sendRes, 'Erro HTTP ' . $sendRes['status'] . ' na Evolution API.'));
            }

            $doneIso = gmdate('Y-m-d\TH:i:s\Z');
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
            $sent++;
        } catch (Throwable $sendErr) {
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/wa_dispatches?id=eq.' . rawurlencode($dispatchId),
                ['status' => 'failed', 'error_message' => mb_substr($sendErr->getMessage(), 0, 240)]
            );
            $failed++;
        }
    }

    // Atualizar contadores e conclusão de campanhas ativas
    foreach (array_keys($activeById) as $cid) {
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
            if ($queuedC === 0) {
                $campPatch['status'] = 'completed';
            }
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/wa_campaigns?id=eq.' . rawurlencode($cid),
                $campPatch
            );
        }
    }

    // Descobrir próximo horário agendado
    $nextRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/wa_dispatches?campaign_id=in.' . rawurlencode($campaignIdsParam)
            . '&status=eq.queued&select=scheduled_for&order=scheduled_for.asc&limit=1'
    );
    $nextScheduledFor = is_array($nextRes['body'][0] ?? null)
        ? ($nextRes['body'][0]['scheduled_for'] ?? null)
        : null;

    http_response_code(200);
    echo json_encode([
        'ok' => true,
        'processed' => $processed,
        'sent' => $sent,
        'failed' => $failed,
        'nextScheduledFor' => $nextScheduledFor,
    ]);
} catch (Throwable $e) {
    error_log('FamiCash evolution-worker error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage() ?: 'Erro no worker de envios WhatsApp.']);
}
