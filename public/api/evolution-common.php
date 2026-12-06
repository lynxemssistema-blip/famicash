<?php
declare(strict_types=1);

/**
 * FamiCash — Biblioteca compartilhada Evolution API + Funil WhatsApp (Exclusiva Super Admin)
 * Acesso HTTP direto bloqueado via .htaccess.
 */
require_once __DIR__ . '/asaas-common.php';

/** @return array{userId: string, email: string, profile: array<string, mixed>} */
function requireSuperAdminAuth(array $config): array
{
    $auth = authenticateJwtUser($config);
    if (empty($auth['profile']['is_super_admin'])) {
        http_response_code(403);
        echo json_encode(['error' => 'Acesso exclusivo do Super Admin.']);
        exit;
    }
    return $auth;
}

/** @return array<string, mixed> */
function getMergedEvolutionSettings(array $config): array
{
    $defaults = [
        'api_url' => rtrim((string) ($config['EVOLUTION_API_URL'] ?? ''), '/'),
        'global_api_key' => trim((string) ($config['EVOLUTION_API_KEY'] ?? '')),
        'default_instance' => trim((string) ($config['EVOLUTION_DEFAULT_INSTANCE'] ?? 'Suporte Lynx')) ?: 'Suporte Lynx',
        'assistant_instance' => '',
        'assistant_phone' => '',
        'instance_token' => trim((string) ($config['EVOLUTION_INSTANCE_TOKEN'] ?? '')),
        'instance_aliases' => [
            'Suporte Lynx' => trim((string) ($config['EVOLUTION_DISPLAY_NAME'] ?? 'Lynx EMS Sistema')) ?: 'Lynx EMS Sistema',
        ],
        'min_delay_seconds' => 90,
        'max_delay_seconds' => 210,
        'daily_limit_per_instance' => 60,
    ];

    try {
        $res = supabaseAdminRequest($config, 'GET', '/rest/v1/wa_settings?id=eq.default&select=*&limit=1');
        $row = is_array($res['body'][0] ?? null) ? $res['body'][0] : null;
        if ($row) {
            if (!empty($row['api_url'])) {
                $defaults['api_url'] = rtrim((string) $row['api_url'], '/');
            }
            if (!empty($row['global_api_key'])) {
                $defaults['global_api_key'] = trim((string) $row['global_api_key']);
            }
            if (!empty($row['default_instance'])) {
                $defaults['default_instance'] = trim((string) $row['default_instance']);
            }
            if (!empty($row['assistant_instance'])) {
                $defaults['assistant_instance'] = trim((string) $row['assistant_instance']);
            }
            if (!empty($row['assistant_phone'])) {
                $defaults['assistant_phone'] = normalizeWhatsappPhone((string) $row['assistant_phone']);
            }
            if (!empty($row['instance_token'])) {
                $defaults['instance_token'] = trim((string) $row['instance_token']);
            }
            if (is_array($row['instance_aliases'] ?? null)) {
                $defaults['instance_aliases'] = array_merge($defaults['instance_aliases'], $row['instance_aliases']);
            }
            if (isset($row['min_delay_seconds'])) {
                $defaults['min_delay_seconds'] = max(60, (int) $row['min_delay_seconds']);
            }
            if (isset($row['max_delay_seconds'])) {
                $defaults['max_delay_seconds'] = max($defaults['min_delay_seconds'], min(900, (int) $row['max_delay_seconds']));
            }
            if (isset($row['daily_limit_per_instance'])) {
                $defaults['daily_limit_per_instance'] = max(1, min(200, (int) $row['daily_limit_per_instance']));
            }
        }
    } catch (Throwable $ignore) {
        // Fallback para config.php caso wa_settings ainda esteja vazia
    }

    return $defaults;
}

function isWithinBrazilBusinessHours(int $ts): bool
{
    $tz = new DateTimeZone('America/Sao_Paulo');
    $dt = (new DateTimeImmutable('@' . $ts))->setTimezone($tz);
    $hour = (int) $dt->format('G');
    return $hour >= 8 && $hour < 21;
}

function adjustTimestampToBrazilBusinessHours(int $ts): int
{
    $tz = new DateTimeZone('America/Sao_Paulo');
    $dt = (new DateTimeImmutable('@' . $ts))->setTimezone($tz);
    $hour = (int) $dt->format('G');
    if ($hour >= 8 && $hour < 21) {
        return $ts;
    }
    if ($hour < 8) {
        $target = $dt->setTime(8, 0, 0);
    } else {
        $target = $dt->modify('+1 day')->setTime(8, 0, 0);
    }
    return $target->getTimestamp() + random_int(0, 300);
}

function getBrazilDayStartUtcIso(int $ts): string
{
    $tz = new DateTimeZone('America/Sao_Paulo');
    $dt = (new DateTimeImmutable('@' . $ts))->setTimezone($tz)->setTime(0, 0, 0);
    return $dt->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z');
}

function resolveInstanceDisplayName(string $technicalName, array $settings): string
{
    $aliases = is_array($settings['instance_aliases'] ?? null) ? $settings['instance_aliases'] : [];
    $clean = trim($technicalName);
    if ($clean !== '' && !empty($aliases[$clean])) {
        return (string) $aliases[$clean];
    }
    if (mb_strtolower($clean) === 'suporte lynx') {
        return 'Lynx EMS Sistema';
    }
    return $clean;
}

function normalizeWhatsappPhone(string $raw): string
{
    $stripped = preg_replace('/@.*$/', '', trim($raw)) ?? '';
    $digits = preg_replace('/\D+/', '', $stripped) ?? '';
    if (strlen($digits) < 10 || strlen($digits) > 15) {
        return '';
    }
    if ((strlen($digits) === 10 || strlen($digits) === 11) && !str_starts_with($digits, '55')) {
        $digits = '55' . $digits;
    }
    return $digits;
}

/** @return string[] */
function buildBrPhoneVariants(string $rawPhone): array
{
    $phone = normalizeWhatsappPhone($rawPhone);
    if ($phone === '') {
        return [];
    }
    $variants = [$phone];
    if (str_starts_with($phone, '55')) {
        if (strlen($phone) === 12) {
            $variants[] = substr($phone, 0, 4) . '9' . substr($phone, 4);
        } elseif (strlen($phone) === 13 && $phone[4] === '9') {
            $variants[] = substr($phone, 0, 4) . substr($phone, 5);
        }
    }
    return array_values(array_unique($variants));
}

function extractEvolutionErrorMessage(array $res, string $fallback): string
{
    $body = $res['body'] ?? null;
    if (is_array($body)) {
        $respMsg = $body['response']['message'] ?? null;
        if (is_string($respMsg) && trim($respMsg) !== '') {
            return trim($respMsg);
        }
        if (is_array($respMsg)) {
            $parts = [];
            foreach ($respMsg as $entry) {
                if (is_string($entry) && trim($entry) !== '') {
                    $parts[] = trim($entry);
                } elseif (is_array($entry)) {
                    $num = (string) ($entry['number'] ?? '');
                    if (array_key_exists('exists', $entry) && $entry['exists'] === false) {
                        $parts[] = $num !== ''
                            ? "Número {$num} não possui WhatsApp ativo"
                            : 'Número sem WhatsApp ativo';
                    } elseif (!empty($entry['message'])) {
                        $parts[] = trim((string) $entry['message']);
                    } else {
                        $encoded = json_encode($entry, JSON_UNESCAPED_UNICODE);
                        if (is_string($encoded) && $encoded !== '') {
                            $parts[] = $encoded;
                        }
                    }
                }
            }
            if (!empty($parts)) {
                return implode('; ', $parts);
            }
        }
        if (isset($body['errors'][0]['description'])) {
            return (string) $body['errors'][0]['description'];
        }
        if (!empty($body['message'])) {
            return is_array($body['message'])
                ? implode('; ', array_map('strval', $body['message']))
                : (string) $body['message'];
        }
        if (!empty($body['error'])) {
            return (string) $body['error'];
        }
    }
    if (!empty($res['raw']) && is_string($res['raw'])) {
        $snippet = trim(mb_substr($res['raw'], 0, 220));
        if ($snippet !== '') {
            return $fallback . ' (' . $snippet . ')';
        }
    }
    return $fallback;
}

function sanitizeContactFirstName(string $contactName): string
{
    $clean = trim(preg_replace('/\s+/', ' ', $contactName) ?? '');
    if ($clean === '' || preg_match('/^\+?\d+$/', $clean)) {
        return '';
    }
    $first = explode(' ', $clean)[0] ?? '';
    $first = preg_replace('/[^\p{L}]/u', '', $first) ?? '';
    if (mb_strlen($first) < 2) {
        return '';
    }
    return mb_substr($first, 0, 22);
}

function generateTrackingCode(): string
{
    $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789abcdefghjkmnpqrstuvwxyz';
    $max = strlen($chars) - 1;
    $out = '';
    for ($i = 0; $i < 10; $i++) {
        $out .= $chars[random_int(0, $max)];
    }
    return $out;
}

function buildUniqueFamiCashMessage(
    string $contactName,
    string $trackingUrl,
    int $variantSeed,
    bool $includeOptOut = true
): string {
    $first = sanitizeContactFirstName($contactName);

    $greetings = $first !== ''
        ? [
            "Olá, {$first}! Tudo bem?",
            "Oi, {$first}! Passando rapidinho por aqui.",
            "Olá, {$first}, espero que esteja tudo ótimo!",
            "Oi {$first}, tudo certo por aí?",
            "E aí, {$first}! Uma dica rápida pra facilitar seu dia:",
            "Olá, {$first}! Quero te apresentar uma novidade prática:",
        ]
        : [
            'Olá! Tudo bem?',
            'Oi! Passando rapidinho por aqui.',
            'Olá, tudo ótimo por aí?',
            'Oi! Uma dica rápida e útil para o seu dia:',
            'Olá! Quero te mostrar algo bem prático:',
            'Oi! Tudo bem com você?',
        ];

    $bodies = [
        'Conhece o *FamiCash*? É um app simples para organizar suas contas pessoais, da família, churrascos e eventos em um só lugar — sem planilha.',
        'Sabe quando fica confuso controlar gastos pessoais e contas da casa ou da galera? O *FamiCash* separa sua carteira privada dos seus grupos com transparência.',
        'Com o *FamiCash* você registra gastos na hora (até por foto da notinha) e acompanha orçamento, metas e rateios de casa, viagens ou festas.',
        'Estamos liberando o *FamiCash* para quem quer clareza no dinheiro do mês: sua conta individual fica 100% privada e os grupos ficam sempre organizados.',
        'Chega de notinha perdida ou conta errada no fim do mês! No *FamiCash* você organiza finanças pessoais e de grupos direto pelo celular.',
        'Quer saber para onde o dinheiro está indo sem complicação? O *FamiCash* traz Semáforo de Gastos, metas e espaço separado para você e sua família.',
        'Novidade no *FamiCash*: agora além de controlar contas pessoais e grupos, você também simula quanto seu dinheiro rende na Poupança, CDB, Tesouro Direto e LCI/LCA com impostos reais.',
    ];

    $freeHooks = [
        'Você já começa na *Versão Grátis* na hora, sem precisar de cartão:',
        'O acesso inicial na *Versão Grátis* já vem liberado assim que você cria sua conta:',
        'Você pode criar sua conta na *Versão Grátis* em menos de 1 minuto:',
        'Experimente gratuitamente hoje mesmo com a *Versão Grátis* ativa no cadastro:',
        'Comece agora sem custo na *Versão Grátis*:',
    ];

    $g = $greetings[$variantSeed % count($greetings)];
    $b = $bodies[(int) floor($variantSeed / 2) % count($bodies)];
    $f = $freeHooks[(int) floor($variantSeed / 3 + $variantSeed) % count($freeHooks)];

    $msg = "{$g}\n\n{$b}\n\n{$f}\n{$trackingUrl}";
    if ($includeOptOut) {
        $msg .= "\n\n_Se não quiser receber avisos, responda PARAR._";
    }
    return $msg;
}

function evolutionRequest(
    string $baseUrl,
    string $apiKey,
    string $method,
    string $pathAndQuery,
    ?array $payload = null,
    int $timeout = 25
): array {
    $cleanUrl = rtrim($baseUrl, '/');
    if ($cleanUrl === '') {
        throw new RuntimeException('URL da Evolution API não configurada.');
    }
    if ($apiKey === '') {
        throw new RuntimeException('API Key / Token da Evolution API não configurado.');
    }

    return httpJsonRequest(
        $method,
        $cleanUrl . $pathAndQuery,
        [
            'Content-Type: application/json',
            'Accept: application/json',
            'apikey: ' . $apiKey,
        ],
        $payload,
        $timeout
    );
}

function isPhoneLockedForMonth(array $config, string $phone, string $sentMonth): bool
{
    $res = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/wa_dispatches?phone=eq.' . rawurlencode($phone)
            . '&sent_month=eq.' . rawurlencode($sentMonth)
            . '&status=in.(queued,sending,sent)&select=id&limit=1'
    );
    return $res['status'] === 200 && is_array($res['body']) && count($res['body']) > 0;
}
