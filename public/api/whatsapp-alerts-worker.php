<?php
declare(strict_types=1);

/**
 * FamiCash — Cron Worker de Alertas Proativos no WhatsApp (Vencimentos D-0/D-1 e Resumo Semanal)
 * Respeita janela 08h-21h BRT e deduplicação estrita via `whatsapp_alert_dedup`.
 */
require_once __DIR__ . '/whatsapp-ai-common.php';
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

    if ($cronTokenExpected !== '' && $cronTokenProvided !== '' && hash_equals($cronTokenExpected, $cronTokenProvided)) {
        // Autorizado via cron
    } else {
        requireSuperAdminAuth($config);
    }

    $nowTs = time();
    if (!isWithinBrazilBusinessHours($nowTs)) {
        http_response_code(200);
        echo json_encode(['ok' => true, 'sent' => 0, 'outsideBusinessHours' => true]);
        exit;
    }

    $settings = getMergedEvolutionSettings($config);
    $instanceName = resolveAssistantInstanceName($settings);
    $appUrl = rtrim((string) ($config['APP_URL'] ?? 'https://famicash.lynxems.com.br'), '/');

    $tz = new DateTimeZone('America/Sao_Paulo');
    $nowBr = new DateTimeImmutable('now', $tz);
    $todayBr = $nowBr->format('Y-m-d');
    $tomorrowBr = $nowBr->modify('+1 day')->format('Y-m-d');
    $weekKey = $nowBr->format('o-\WW');
    $isSundayEvening = ((int) $nowBr->format('N') === 7) && ((int) $nowBr->format('G') >= 18);

    $linksRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/whatsapp_links?verified_at=not.is.null&enabled=eq.true&select=*'
    );
    $links = is_array($linksRes['body']) ? $linksRes['body'] : [];

    $sentDue = 0;
    $sentWeekly = 0;

    foreach ($links as $lnk) {
        if (!is_array($lnk) || empty($lnk['user_id']) || empty($lnk['phone_e164'])) {
            continue;
        }
        $userId = (string) $lnk['user_id'];
        $phone = (string) $lnk['phone_e164'];

        // 1. Alertas de vencimentos D-0 e D-1
        if (!empty($lnk['alert_due_bills'])) {
            $billsRes = supabaseAdminRequest(
                $config,
                'GET',
                '/rest/v1/scheduled_items?user_id=eq.' . rawurlencode($userId)
                    . '&status=eq.active&type=eq.expense'
                    . '&next_due_date=gte.' . $todayBr
                    . '&next_due_date=lte.' . $tomorrowBr
                    . '&select=id,title,amount,next_due_date'
            );
            $bills = is_array($billsRes['body']) ? $billsRes['body'] : [];
            $toAlert = [];
            foreach ($bills as $b) {
                $alertKey = 'bill:' . (string) $b['id'] . ':' . (string) $b['next_due_date'];
                $dedupCheck = supabaseAdminRequest(
                    $config,
                    'GET',
                    '/rest/v1/whatsapp_alert_dedup?user_id=eq.' . rawurlencode($userId)
                        . '&alert_key=eq.' . rawurlencode($alertKey) . '&select=id&limit=1'
                );
                if (is_array($dedupCheck['body']) && count($dedupCheck['body']) > 0) {
                    continue;
                }
                $toAlert[] = ['bill' => $b, 'alert_key' => $alertKey];
            }

            if (count($toAlert) > 0) {
                $lines = ["⏰ *Lembrete FamiCash — Contas Vencendo*"];
                foreach ($toAlert as $entry) {
                    $b = $entry['bill'];
                    $when = $b['next_due_date'] === $todayBr ? 'HOJE' : 'AMANHÃ';
                    $lines[] = sprintf('• *%s* (%s): *%s*', (string) $b['title'], $when, formatBrlAmount((float) $b['amount']));
                }
                $lines[] = "\nAcesse para dar baixa: {$appUrl}";
                try {
                    evolutionSendWhatsAppText($settings, $instanceName, $phone, implode("\n", $lines));
                    foreach ($toAlert as $entry) {
                        supabaseAdminRequest($config, 'POST', '/rest/v1/whatsapp_alert_dedup', [
                            'user_id' => $userId,
                            'alert_key' => $entry['alert_key'],
                        ]);
                    }
                    $sentDue++;
                } catch (Throwable $ignore) {
                    // Próximo usuário
                }
            }
        }

        // 2. Resumo semanal aos domingos à noite
        if ($isSundayEvening && !empty($lnk['alert_weekly_summary'])) {
            $weeklyAlertKey = 'weekly:' . $weekKey;
            $dedupCheck = supabaseAdminRequest(
                $config,
                'GET',
                '/rest/v1/whatsapp_alert_dedup?user_id=eq.' . rawurlencode($userId)
                    . '&alert_key=eq.' . rawurlencode($weeklyAlertKey) . '&select=id&limit=1'
            );
            if (!is_array($dedupCheck['body']) || count($dedupCheck['body']) === 0) {
                $defGroupId = (($lnk['default_space_type'] ?? 'personal') === 'group' && !empty($lnk['default_group_id']))
                    ? (string) $lnk['default_group_id']
                    : null;
                $summary = buildUserMonthlySummaryText($config, $userId, $defGroupId, $defGroupId ? 'do Grupo' : 'Pessoal', 0);
                $msg = "🗓️ *Resumo Semanal FamiCash*\n\n" . $summary['text'] . "\n\nVeja os detalhes: {$appUrl}";
                try {
                    evolutionSendWhatsAppText($settings, $instanceName, $phone, $msg);
                    supabaseAdminRequest($config, 'POST', '/rest/v1/whatsapp_alert_dedup', [
                        'user_id' => $userId,
                        'alert_key' => $weeklyAlertKey,
                    ]);
                    $sentWeekly++;
                } catch (Throwable $ignore) {
                    // Próximo usuário
                }
            }
        }
    }

    http_response_code(200);
    echo json_encode([
        'ok' => true,
        'sent_due_alerts' => $sentDue,
        'sent_weekly_summaries' => $sentWeekly,
    ]);
} catch (Throwable $e) {
    error_log('FamiCash whatsapp-alerts-worker error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => 'Erro no worker de alertas WhatsApp.']);
}
