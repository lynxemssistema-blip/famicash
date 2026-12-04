<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');

$configPath = __DIR__ . '/config.php';
/** @var array<string, mixed> $config */
$config = file_exists($configPath) ? (require $configPath) : [];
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
header('Access-Control-Allow-Headers: Content-Type, Authorization');
header('Access-Control-Allow-Methods: POST, OPTIONS');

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

if (!file_exists($configPath)) {
    http_response_code(500);
    echo json_encode(['error' => 'Arquivo api/config.php não configurado no servidor.']);
    exit;
}

function checkScanRateLimit(string $userId, int $maxHits = 30, int $windowSeconds = 900): bool
{
    $dir = rtrim(sys_get_temp_dir(), '/\\');
    $path = $dir . DIRECTORY_SEPARATOR . 'famicash_scan_' . sha1($userId) . '.json';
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
        throw new RuntimeException('Falha na comunicação externa: ' . $err);
    }

    return ['status' => $status, 'body' => json_decode($raw, true), 'raw' => $raw];
}

try {
    $supabaseUrl = rtrim((string) ($config['SUPABASE_URL'] ?? ''), '/');
    $secretKey = (string) ($config['SUPABASE_SECRET_KEY'] ?? '');
    $geminiKey = trim((string) ($config['GEMINI_API_KEY'] ?? ''));
    $geminiModel = trim((string) ($config['GEMINI_MODEL'] ?? 'gemini-2.5-flash')) ?: 'gemini-2.5-flash';

    if ($supabaseUrl === '' || $secretKey === '') {
        throw new RuntimeException('Credenciais do Supabase ausentes em config.php.');
    }

    // 1. Validar sessão do usuário logado no Supabase
    $token = readBearerToken();
    if ($token === '') {
        http_response_code(401);
        echo json_encode(['error' => 'Sessão expirada. Faça login novamente para usar a leitura por IA.']);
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
    $userEmail = (string) ($userCheck['body']['email'] ?? '');

    if (!checkScanRateLimit($userId, 30, 900)) {
        http_response_code(429);
        echo json_encode(['error' => 'Limite temporário de leituras por IA atingido. Aguarde alguns minutos.']);
        exit;
    }

    if ($geminiKey === '' || $geminiKey === 'sua_chave_google_ai_studio') {
        http_response_code(503);
        echo json_encode([
            'error' => 'Chave da IA Gemini ainda não configurada em api/config.php (GEMINI_API_KEY).',
        ]);
        exit;
    }

    // 2. Validar imagem e categorias recebidas
    $rawBody = file_get_contents('php://input');
    $input = json_decode($rawBody ?: '{}', true);
    if (!is_array($input)) {
        http_response_code(400);
        echo json_encode(['error' => 'Corpo da requisição inválido.']);
        exit;
    }

    $imageBase64 = trim((string) ($input['image_base64'] ?? ''));
    $mimeType = trim((string) ($input['mime_type'] ?? 'image/jpeg'));
    $todayDate = trim((string) ($input['today_date'] ?? gmdate('Y-m-d')));
    $rawCategories = is_array($input['categories'] ?? null) ? $input['categories'] : [];

    if ($imageBase64 === '' || strlen($imageBase64) > 5500000) {
        http_response_code(400);
        echo json_encode(['error' => 'Imagem inválida ou muito grande. Tente novamente.']);
        exit;
    }

    $decodedBytes = base64_decode($imageBase64, true);
    if ($decodedBytes === false || strlen($decodedBytes) < 12) {
        http_response_code(400);
        echo json_encode(['error' => 'Imagem codificada inválida. Tente tirar a foto novamente.']);
        exit;
    }

    $detectedMime = null;
    if (substr($decodedBytes, 0, 3) === "\xFF\xD8\xFF") {
        $detectedMime = 'image/jpeg';
    } elseif (substr($decodedBytes, 0, 8) === "\x89PNG\r\n\x1A\n") {
        $detectedMime = 'image/png';
    } elseif (substr($decodedBytes, 0, 4) === 'RIFF' && substr($decodedBytes, 8, 4) === 'WEBP') {
        $detectedMime = 'image/webp';
    }
    unset($decodedBytes);

    if ($detectedMime === null) {
        http_response_code(400);
        echo json_encode(['error' => 'Formato de imagem inválido. Envie JPG, PNG ou WebP válido.']);
        exit;
    }
    $mimeType = $detectedMime;

    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $todayDate)) {
        $todayDate = date('Y-m-d');
    }

    $categories = [];
    $categoryIds = [];
    foreach ($rawCategories as $cat) {
        if (is_array($cat) && !empty($cat['id']) && !empty($cat['name'])) {
            $id = (string) $cat['id'];
            $name = (string) $cat['name'];
            $type = (($cat['type'] ?? 'expense') === 'income') ? 'income' : 'expense';
            $categories[] = ['id' => $id, 'name' => $name, 'type' => $type];
            $categoryIds[$id] = $type;
        }
    }

    $catListText = implode("\n", array_map(
        fn($c) => "- id=\"{$c['id']}\" | nome=\"{$c['name']}\" | tipo={$c['type']}",
        $categories
    ));

    $prompt = <<<PROMPT
Você é um agente especialista em leitura de notas fiscais, cupons fiscais brasileiros (NFC-e, SAT, Cupom Não Fiscal), comprovantes de cartão, comprovantes Pix e boletos do aplicativo FamiCash.

Analise a imagem enviada e extraia os dados financeiros com precisão:
1. "is_receipt": true se a imagem for um cupom fiscal, notinha, recibo, comprovante de pagamento/Pix ou conta/boleto; false se for uma foto aleatória sem relação financeira.
2. "description": Nome curto e claro da despesa/receita em Português (ex.: "Supermercado Assaí", "Farmácia Drogasil", "Padaria Pão Quente", "Posto Ipiranga", "Conta de Energia"). Máximo 60 caracteres.
3. "amount": Valor LÍQUIDO TOTAL efetivamente pago em reais (número decimal positivo, ex.: 142.85). Ignore subtotal antes de desconto e ignore troco. Se houver "Valor a Pagar" / "Total R$", use o valor final pago.
4. "transaction_date": Data da compra/pagamento no formato YYYY-MM-DD. Se não estiver visível na nota, use "{$todayDate}".
5. "type": "expense" para compras/gastos/pagamentos (padrão) ou "income" apenas se for claramente um comprovante de recebimento/depósito.
6. "category_id": Escolha o "id" da categoria mais adequada na lista abaixo (ou "" se nenhuma lista foi enviada):
{$catListText}
7. "confidence": "high" se valor, local e data estiverem nítidos; "medium" se algum trecho estiver parcialmente legível; "low" se estiver muito borrado, cortado ou ilegível.
8. "items_summary": Resumo curto em português dos principais itens ou forma de pagamento detectada (máx. 90 caracteres).
9. "warning": Mensagem curta em português caso haja algo duvidoso para o usuário conferir (ou "" se estiver tudo nítido).
PROMPT;

    // 3. Chamar Google Gemini API com JSON Schema estrito
    $geminiUrl = sprintf(
        'https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent?key=%s',
        rawurlencode($geminiModel),
        rawurlencode($geminiKey)
    );

    $geminiPayload = [
        'contents' => [
            [
                'parts' => [
                    ['text' => $prompt],
                    [
                        'inline_data' => [
                            'mime_type' => $mimeType,
                            'data' => $imageBase64,
                        ],
                    ],
                ],
            ],
        ],
        'generationConfig' => [
            'temperature' => 0.1,
            'responseMimeType' => 'application/json',
            'responseSchema' => [
                'type' => 'OBJECT',
                'properties' => [
                    'is_receipt' => ['type' => 'BOOLEAN'],
                    'description' => ['type' => 'STRING'],
                    'amount' => ['type' => 'NUMBER'],
                    'transaction_date' => ['type' => 'STRING'],
                    'type' => ['type' => 'STRING', 'enum' => ['expense', 'income']],
                    'category_id' => ['type' => 'STRING'],
                    'confidence' => ['type' => 'STRING', 'enum' => ['high', 'medium', 'low']],
                    'items_summary' => ['type' => 'STRING'],
                    'warning' => ['type' => 'STRING'],
                ],
                'required' => [
                    'is_receipt',
                    'description',
                    'amount',
                    'transaction_date',
                    'type',
                    'category_id',
                    'confidence',
                    'items_summary',
                    'warning',
                ],
            ],
        ],
    ];

    $geminiRes = httpJsonRequest('POST', $geminiUrl, ['Content-Type: application/json'], $geminiPayload, 35);

    if ($geminiRes['status'] >= 400 || !is_array($geminiRes['body'])) {
        $apiErr = is_array($geminiRes['body']) && isset($geminiRes['body']['error']['message'])
            ? (string) $geminiRes['body']['error']['message']
            : 'Erro ao consultar o agente de IA Gemini.';
        throw new RuntimeException($apiErr);
    }

    $candidateText = $geminiRes['body']['candidates'][0]['content']['parts'][0]['text'] ?? '';
    $parsed = json_decode((string) $candidateText, true);
    if (!is_array($parsed)) {
        throw new RuntimeException('Não foi possível interpretar o retorno da IA para esta foto.');
    }

    // 4. Normalizar e validar resultado
    $isReceipt = (bool) ($parsed['is_receipt'] ?? false);
    $type = (($parsed['type'] ?? 'expense') === 'income') ? 'income' : 'expense';
    $amount = round(max(0, (float) ($parsed['amount'] ?? 0)), 2);
    $description = mb_substr(trim((string) ($parsed['description'] ?? '')), 0, 80);
    $txDate = trim((string) ($parsed['transaction_date'] ?? $todayDate));
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $txDate)) {
        $txDate = $todayDate;
    }

    $catId = trim((string) ($parsed['category_id'] ?? ''));
    if ($catId === '' || !isset($categoryIds[$catId]) || $categoryIds[$catId] !== $type) {
        $catId = '';
        foreach ($categories as $c) {
            if ($c['type'] === $type) {
                $catId = $c['id'];
                break;
            }
        }
    }

    $confidence = (string) ($parsed['confidence'] ?? 'medium');
    if (!in_array($confidence, ['high', 'medium', 'low'], true)) {
        $confidence = 'medium';
    }

    $result = [
        'is_receipt' => $isReceipt,
        'description' => $description !== '' ? $description : ($isReceipt ? 'Compra em estabelecimento' : ''),
        'amount' => $amount,
        'transaction_date' => $txDate,
        'type' => $type,
        'category_id' => $catId,
        'confidence' => $confidence,
        'items_summary' => mb_substr(trim((string) ($parsed['items_summary'] ?? '')), 0, 120),
        'warning' => mb_substr(trim((string) ($parsed['warning'] ?? '')), 0, 160),
    ];

    // 5. Registrar leitura no Histórico de Auditoria (sem armazenar a foto)
    httpJsonRequest('POST', $supabaseUrl . '/rest/v1/audit_logs', [
        'apikey: ' . $secretKey,
        'Authorization: Bearer ' . $secretKey,
        'Content-Type: application/json',
    ], [
        'user_id' => $userId,
        'actor_email' => $userEmail,
        'actor_name' => '',
        'action' => 'receipt_scanned',
        'entity_type' => 'transactions',
        'summary' => $isReceipt
            ? sprintf('Escaneou notinha via IA: "%s" (R$ %.2f)', $result['description'], $result['amount'])
            : 'Tentou escanear imagem via IA (não reconhecida como cupom)',
        'metadata' => ['confidence' => $confidence, 'model' => $geminiModel],
    ], 10);

    http_response_code(200);
    echo json_encode(['ok' => true, 'result' => $result]);
} catch (Throwable $e) {
    error_log('FamiCash scan-receipt error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => 'Não foi possível processar a imagem da notinha no momento. Tente novamente.']);
}
