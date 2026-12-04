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

function checkStatementRateLimit(string $userId, int $maxHits = 20, int $windowSeconds = 900): bool
{
    $dir = rtrim(sys_get_temp_dir(), '/\\');
    $path = $dir . DIRECTORY_SEPARATOR . 'famicash_stmt_' . sha1($userId) . '.json';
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
    int $timeout = 60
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

    // 1. Validar sessão JWT do usuário
    $token = readBearerToken();
    if ($token === '') {
        http_response_code(401);
        echo json_encode(['error' => 'Sessão expirada. Faça login novamente para importar extratos PDF.']);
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

    if (!checkStatementRateLimit($userId, 20, 900)) {
        http_response_code(429);
        echo json_encode(['error' => 'Limite temporário de leitura de extratos atingido. Aguarde alguns minutos.']);
        exit;
    }

    if ($geminiKey === '' || $geminiKey === 'sua_chave_google_ai_studio') {
        http_response_code(503);
        echo json_encode([
            'error' => 'Chave da IA Gemini ainda não configurada em api/config.php (GEMINI_API_KEY).',
        ]);
        exit;
    }

    // 2. Validar PDF e parâmetros recebidos
    $rawBody = file_get_contents('php://input');
    $input = json_decode($rawBody ?: '{}', true);
    if (!is_array($input)) {
        http_response_code(400);
        echo json_encode(['error' => 'Corpo da requisição inválido.']);
        exit;
    }

    $pdfBase64 = trim((string) ($input['pdf_base64'] ?? ''));
    $bankHint = trim((string) ($input['bank_hint'] ?? 'Detectar automático'));
    $fileName = mb_substr(trim((string) ($input['file_name'] ?? 'extrato.pdf')), 0, 120);
    $rawCategories = is_array($input['categories'] ?? null) ? $input['categories'] : [];

    if ($pdfBase64 === '' || strlen($pdfBase64) > 9500000) {
        http_response_code(400);
        echo json_encode([
            'error' => 'Arquivo PDF ausente ou muito grande (máximo ~6 MB). Para extratos muito extensos, prefira exportar em OFX ou CSV pelo app do banco.',
        ]);
        exit;
    }

    $decodedBytes = base64_decode($pdfBase64, true);
    if ($decodedBytes === false || strlen($decodedBytes) < 16 || strpos(substr($decodedBytes, 0, 16), '%PDF-') === false) {
        http_response_code(400);
        echo json_encode(['error' => 'O arquivo enviado não é um PDF bancário válido.']);
        exit;
    }
    unset($decodedBytes);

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
Você é um especialista contábil brasileiro que extrai extratos bancários e faturas de cartão de crédito em PDF (Nubank, C6 Bank, Itaú, Banco do Brasil, Inter, Bradesco, Santander, Caixa e outros bancos do Brasil).

Dica de banco informada pelo usuário: "{$bankHint}".

Analise TODAS as páginas deste PDF e retorne JSON estrito seguindo o schema:
1. "bank_name": Nome limpo do banco detectado (ex.: "Nubank", "C6 Bank", "Itaú", "Banco do Brasil").
2. "account_type": "credit_card" se o documento for fatura/extrato de cartão de crédito; "savings" se for conta poupança; caso contrário "checking" (conta corrente/digital).
3. "account_number": Número da conta bancária (sem pontuação desnecessária ou como impresso, ex.: "12345-6") OU, se for cartão de crédito, apenas os 4 últimos dígitos do cartão (ex.: "4829"). Retorne "" se não estiver impresso.
4. "branch": Número da agência (ex.: "0001" ou "1234-5"), ou "" se não houver.
5. "period_start": Primeira data do extrato/fatura no formato YYYY-MM-DD (ou "" se não houver).
6. "period_end": Última data (ou vencimento) no formato YYYY-MM-DD (ou "" se não houver).
7. "has_opening_balance" e "opening_balance": true + valor numérico do "Saldo Anterior / Saldo Inicial" quando constar explicitamente em conta corrente; caso contrário false e 0.
8. "has_closing_balance" e "closing_balance": true + valor numérico do "Saldo Final / Saldo Disponível" (ou "Total da Fatura" em faturas de cartão de crédito) quando constar explicitamente; caso contrário false e 0.
9. "entries": Lista de TODAS as movimentações financeiras reais do extrato ou fatura, na ordem em que aparecem:
   - Em EXTRATO DE CONTA: IGNORE linhas de resumo/saldo ("Saldo Anterior", "Saldo do Dia", "Saldo Final", "S A L D O", "Total de Entradas", "Total de Saídas"). "income" para créditos/entradas/Pix recebido/salário/estorno; "expense" para débitos/saídas/pagamentos/Pix enviado/compras.
   - Em FATURA DE CARTÃO DE CRÉDITO: extraia todas as compras e parcelamentos como "expense" (mantendo indicação de parcela na descrição, ex.: "Mercado Livre (3/10)"), estornos/descontos na fatura como "income", e IGNORE linhas de pagamento da fatura anterior ("Pagamento recebido", "Crédito de fatura") e resumo "Total da fatura".
   - Para cada lançamento real:
     - "transaction_date": Data YYYY-MM-DD (complete com o ano do cabeçalho caso a linha mostre apenas DD/MM).
     - "description": Descrição clara e limpa da movimentação (máx. 80 caracteres).
     - "amount": Valor POSITIVO em reais (número decimal > 0, ex.: 142.85).
     - "type": "income" ou "expense".
     - "category_id": Escolha o "id" mais adequado da lista abaixo (ou "" se incerto):
{$catListText}
10. "warning": Mensagem curta em português se o PDF parecer cortado ou parcialmente ilegível (ou "" se estiver completo).
PROMPT;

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
                            'mime_type' => 'application/pdf',
                            'data' => $pdfBase64,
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
                    'bank_name' => ['type' => 'STRING'],
                    'account_type' => ['type' => 'STRING', 'enum' => ['checking', 'savings', 'credit_card']],
                    'account_number' => ['type' => 'STRING'],
                    'branch' => ['type' => 'STRING'],
                    'period_start' => ['type' => 'STRING'],
                    'period_end' => ['type' => 'STRING'],
                    'has_opening_balance' => ['type' => 'BOOLEAN'],
                    'opening_balance' => ['type' => 'NUMBER'],
                    'has_closing_balance' => ['type' => 'BOOLEAN'],
                    'closing_balance' => ['type' => 'NUMBER'],
                    'warning' => ['type' => 'STRING'],
                    'entries' => [
                        'type' => 'ARRAY',
                        'items' => [
                            'type' => 'OBJECT',
                            'properties' => [
                                'transaction_date' => ['type' => 'STRING'],
                                'description' => ['type' => 'STRING'],
                                'amount' => ['type' => 'NUMBER'],
                                'type' => ['type' => 'STRING', 'enum' => ['income', 'expense']],
                                'category_id' => ['type' => 'STRING'],
                            ],
                            'required' => [
                                'transaction_date',
                                'description',
                                'amount',
                                'type',
                                'category_id',
                            ],
                        ],
                    ],
                ],
                'required' => [
                    'bank_name',
                    'account_type',
                    'account_number',
                    'branch',
                    'period_start',
                    'period_end',
                    'has_opening_balance',
                    'opening_balance',
                    'has_closing_balance',
                    'closing_balance',
                    'warning',
                    'entries',
                ],
            ],
        ],
    ];

    $geminiRes = httpJsonRequest('POST', $geminiUrl, ['Content-Type: application/json'], $geminiPayload, 60);

    if ($geminiRes['status'] >= 400 || !is_array($geminiRes['body'])) {
        $apiErr = is_array($geminiRes['body']) && isset($geminiRes['body']['error']['message'])
            ? (string) $geminiRes['body']['error']['message']
            : 'Erro ao consultar o agente de IA para leitura do extrato.';
        throw new RuntimeException($apiErr);
    }

    $candidateText = $geminiRes['body']['candidates'][0]['content']['parts'][0]['text'] ?? '';
    $parsed = json_decode((string) $candidateText, true);
    if (!is_array($parsed)) {
        throw new RuntimeException('Não foi possível interpretar o conteúdo deste extrato em PDF.');
    }

    // 3. Normalizar lançamentos
    $bankName = mb_substr(trim((string) ($parsed['bank_name'] ?? '')), 0, 50);
    if ($bankName === '') {
        $bankName = ($bankHint !== '' && $bankHint !== 'Detectar automático') ? $bankHint : 'Banco';
    }

    $rawEntries = is_array($parsed['entries'] ?? null) ? $parsed['entries'] : [];
    $entries = [];
    $minDate = '';
    $maxDate = '';

    foreach ($rawEntries as $idx => $item) {
        if (!is_array($item)) {
            continue;
        }
        $txDate = trim((string) ($item['transaction_date'] ?? ''));
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $txDate)) {
            continue;
        }
        $amount = round(abs((float) ($item['amount'] ?? 0)), 2);
        if ($amount <= 0) {
            continue;
        }
        $type = (($item['type'] ?? 'expense') === 'income') ? 'income' : 'expense';
        $desc = mb_substr(trim((string) ($item['description'] ?? '')), 0, 80);
        if ($desc === '') {
            $desc = $type === 'income' ? 'Crédito em conta' : 'Débito em conta';
        }
        $catId = trim((string) ($item['category_id'] ?? ''));
        if ($catId === '' || !isset($categoryIds[$catId]) || $categoryIds[$catId] !== $type) {
            $catId = '';
        }

        if ($minDate === '' || $txDate < $minDate) {
            $minDate = $txDate;
        }
        if ($maxDate === '' || $txDate > $maxDate) {
            $maxDate = $txDate;
        }

        $entries[] = [
            'transaction_date' => $txDate,
            'description' => $desc,
            'amount' => $amount,
            'type' => $type,
            'category_id' => $catId,
            'row_index' => $idx,
        ];
    }

    $periodStart = trim((string) ($parsed['period_start'] ?? ''));
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $periodStart)) {
        $periodStart = $minDate;
    }
    $periodEnd = trim((string) ($parsed['period_end'] ?? ''));
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $periodEnd)) {
        $periodEnd = $maxDate;
    }

    $hasOpening = (bool) ($parsed['has_opening_balance'] ?? false);
    $hasClosing = (bool) ($parsed['has_closing_balance'] ?? false);
    $accountTypeRaw = (string) ($parsed['account_type'] ?? 'checking');
    $accountType = in_array($accountTypeRaw, ['checking', 'savings', 'credit_card'], true) ? $accountTypeRaw : 'checking';
    $accountNumber = mb_substr(trim((string) ($parsed['account_number'] ?? '')), 0, 32);
    $branch = mb_substr(trim((string) ($parsed['branch'] ?? '')), 0, 20);

    $result = [
        'bank_name' => $bankName,
        'account_type' => $accountType,
        'account_number' => $accountNumber,
        'branch' => $branch,
        'period_start' => $periodStart ?: null,
        'period_end' => $periodEnd ?: null,
        'opening_balance' => $hasOpening ? round((float) ($parsed['opening_balance'] ?? 0), 2) : null,
        'closing_balance' => $hasClosing ? round((float) ($parsed['closing_balance'] ?? 0), 2) : null,
        'warning' => mb_substr(trim((string) ($parsed['warning'] ?? '')), 0, 200),
        'entries' => $entries,
    ];

    // 4. Registrar auditoria (sem armazenar o PDF)
    httpJsonRequest('POST', $supabaseUrl . '/rest/v1/audit_logs', [
        'apikey: ' . $secretKey,
        'Authorization: Bearer ' . $secretKey,
        'Content-Type: application/json',
    ], [
        'user_id' => $userId,
        'actor_email' => $userEmail,
        'actor_name' => '',
        'action' => 'statement_pdf_parsed',
        'entity_type' => 'bank_statements',
        'summary' => sprintf(
            'Analisou extrato PDF %s (%s): %d movimentações detectadas',
            $bankName,
            $fileName,
            count($entries)
        ),
        'metadata' => ['bank_name' => $bankName, 'entries' => count($entries), 'model' => $geminiModel],
    ], 10);

    http_response_code(200);
    echo json_encode(['ok' => true, 'result' => $result]);
} catch (Throwable $e) {
    error_log('FamiCash parse-statement error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => 'Não foi possível ler o extrato PDF no momento. Tente exportar em OFX ou CSV pelo banco.']);
}
