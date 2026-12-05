<?php
declare(strict_types=1);

/**
 * FamiCash — Endpoint público de taxas oficiais do Banco Central (SGS)
 * Busca Selic Meta (432), CDI anualizado (4389), IPCA 12m (13522) e TR mensal (226)
 * com cache em disco de 12 horas e fallback seguro.
 */
require_once __DIR__ . '/asaas-common.php';
sendCorsHeaders('GET, OPTIONS', false);

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    echo json_encode(['ok' => true]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    http_response_code(405);
    echo json_encode(['error' => 'Método não permitido.']);
    exit;
}

$fallbackRates = [
    'selic' => 13.75,
    'cdi' => 13.65,
    'ipca' => 4.63,
    'trMonthly' => 0.10,
];

$cacheFile = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'famicash_bcb_rates.json';
$cacheTtlSeconds = 12 * 3600;

if (file_exists($cacheFile) && (time() - (int) @filemtime($cacheFile)) < $cacheTtlSeconds) {
    $cachedRaw = @file_get_contents($cacheFile);
    $cachedJson = is_string($cachedRaw) ? json_decode($cachedRaw, true) : null;
    if (is_array($cachedJson) && !empty($cachedJson['ok']) && is_array($cachedJson['rates'] ?? null)) {
        http_response_code(200);
        echo json_encode($cachedJson);
        exit;
    }
}

function fetchBcbSerie(int $serieId): ?float
{
    $url = 'https://api.bcb.gov.br/dados/serie/bcdata.sgs.' . $serieId . '/dados/ultimos/1?formato=json';
    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 4);
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 3);
    curl_setopt($ch, CURLOPT_HTTPHEADER, ['Accept: application/json', 'User-Agent: FamiCash/1.0']);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if (!is_string($raw) || $status < 200 || $status >= 300) {
        return null;
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded) || !isset($decoded[0]['valor'])) {
        return null;
    }
    $valStr = str_replace(',', '.', (string) $decoded[0]['valor']);
    if (!is_numeric($valStr)) {
        return null;
    }
    return round((float) $valStr, 2);
}

$selicRaw = fetchBcbSerie(432);
$cdiRaw = fetchBcbSerie(4389);
$ipcaRaw = fetchBcbSerie(13522);
$trRaw = fetchBcbSerie(226);

$usedBcb = false;
$rates = $fallbackRates;

if ($selicRaw !== null && $selicRaw >= 1.0 && $selicRaw <= 35.0) {
    $rates['selic'] = $selicRaw;
    $usedBcb = true;
}
if ($cdiRaw !== null && $cdiRaw >= 1.0 && $cdiRaw <= 35.0) {
    $rates['cdi'] = $cdiRaw;
    $usedBcb = true;
} elseif ($usedBcb) {
    $rates['cdi'] = round(max(0.5, $rates['selic'] - 0.10), 2);
}
if ($ipcaRaw !== null && $ipcaRaw >= 0.0 && $ipcaRaw <= 30.0) {
    $rates['ipca'] = $ipcaRaw;
    $usedBcb = true;
}
if ($trRaw !== null && $trRaw >= 0.0 && $trRaw <= 5.0) {
    $rates['trMonthly'] = $trRaw;
}

$payload = [
    'ok' => true,
    'source' => $usedBcb ? 'bcb' : 'fallback',
    'updatedAt' => gmdate('Y-m-d\TH:i:s\Z'),
    'rates' => $rates,
];

if ($usedBcb) {
    @file_put_contents($cacheFile, json_encode($payload));
}

http_response_code(200);
echo json_encode($payload);
