<?php
declare(strict_types=1);

/**
 * FamiCash — Rastreamento de Cliques de Campanhas WhatsApp (/r/<code>)
 */
require_once __DIR__ . '/asaas-common.php';

$config = loadAppConfig();
$appUrl = rtrim((string) ($config['APP_URL'] ?? 'https://famicash.lynxems.com.br'), '/');
$rawCode = trim((string) ($_GET['code'] ?? $_GET['ref'] ?? ''));
$code = preg_replace('/[^A-Za-z0-9_-]/', '', $rawCode) ?? '';

if ($code === '') {
    header('Location: ' . $appUrl, true, 302);
    exit;
}

$ua = strtolower((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''));
$isPreviewBot = $ua === ''
    || str_contains($ua, 'whatsapp')
    || str_contains($ua, 'facebookexternalhit')
    || str_contains($ua, 'facebot')
    || str_contains($ua, 'twitterbot')
    || str_contains($ua, 'telegrambot')
    || str_contains($ua, 'slackbot')
    || str_contains($ua, 'bot');

if (!$isPreviewBot) {
    try {
        $find = supabaseAdminRequest(
            $config,
            'GET',
            '/rest/v1/wa_dispatches?tracking_code=eq.' . rawurlencode($code)
                . '&select=id,click_count,first_clicked_at&limit=1'
        );
        $row = is_array($find['body'][0] ?? null) ? $find['body'][0] : null;
        if ($row && !empty($row['id'])) {
            $nowIso = gmdate('Y-m-d\TH:i:s\Z');
            $patch = [
                'click_count' => ((int) ($row['click_count'] ?? 0)) + 1,
                'last_clicked_at' => $nowIso,
            ];
            if (empty($row['first_clicked_at'])) {
                $patch['first_clicked_at'] = $nowIso;
            }
            supabaseAdminRequest(
                $config,
                'PATCH',
                '/rest/v1/wa_dispatches?id=eq.' . rawurlencode((string) $row['id']),
                $patch
            );
        }
    } catch (Throwable $ignore) {
        // Nunca impedir o redirecionamento do usuário final
    }
}

header('Cache-Control: no-cache, no-store, must-revalidate');
header('Location: ' . $appUrl . '/?ref=' . rawurlencode($code), true, 302);
exit;
