<?php
declare(strict_types=1);

require_once __DIR__ . '/asaas-common.php';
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

$configPath = __DIR__ . '/config.php';
if (!file_exists($configPath)) {
    http_response_code(500);
    echo json_encode(['error' => 'Arquivo api/config.php não configurado no servidor.']);
    exit;
}

try {
    $config = loadAppConfig();
    $supabaseUrl = rtrim((string) ($config['SUPABASE_URL'] ?? ''), '/');
    $secretKey = (string) ($config['SUPABASE_SECRET_KEY'] ?? '');
    $geminiKey = trim((string) ($config['GEMINI_API_KEY'] ?? ''));
    $geminiModel = trim((string) ($config['GEMINI_MODEL'] ?? 'gemini-2.5-flash')) ?: 'gemini-2.5-flash';

    if ($supabaseUrl === '' || $secretKey === '') {
        throw new RuntimeException('Credenciais do Supabase ausentes em config.php.');
    }

    // 1. Validar sessão JWT + acesso Pro (individual, Super Admin ou grupo pago)
    $auth = authenticateJwtUser($config);
    $userId = $auth['userId'];
    $userEmail = $auth['email'];

    if (!userHasActiveProAccess($config, $userId, $auth['profile'])) {
        http_response_code(403);
        echo json_encode([
            'error' => 'A leitura de extratos PDF com IA faz parte do FamiCash Pro ou de grupos com Pacote Ativo.',
        ]);
        exit;
    }

    if (!checkFileRateLimit('stmt_' . $userId, 20, 900)) {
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
7. "has_opening_balance" e "opening_balance": true + valor numérico com sinal (PRESERVE sinal negativo se negativo, ex.: -450.25 quando houver `-`, `D` ou cheque especial) do "Saldo Anterior / Saldo Inicial" quando constar explicitamente em conta corrente; caso contrário false e 0.
8. "has_closing_balance" e "closing_balance": true + valor numérico com sinal (PRESERVE sinal negativo se negativo, ex.: -320.10 quando houver `-`, `D`, parênteses ou cheque especial) do "Saldo Final / Saldo Disponível" (ou "Total da Fatura" em faturas de cartão de crédito) quando constar explicitamente; caso contrário false e 0.
9. "entries": Lista de TODAS as movimentações financeiras reais do extrato ou fatura, na ordem em que aparecem:
   - Em EXTRATO DE CONTA: IGNORE completamente linhas de resumo, saldo ou limite ("Saldo Anterior", "Saldo do Dia", "Saldo Final", "Saldo Disponível", "Saldo + Limite", "Cheque Especial", "S A L D O", "Total de Entradas", "Total de Saídas"). NUNCA inclua saldos ou totais como lançamento!
   - CUIDADO COM ENTRADAS E SAÍDAS: use "income" APENAS para créditos/entradas reais (Pix recebido, salário, TED recebida, estorno, rendimento, depósito); use "expense" para qualquer débito/saída/pagamento/Pix enviado/compra/tarifa/IOF/saque, MESMO quando a coluna de valor vier sem sinal negativo (ex.: coluna "Saída/Débito" ou sufixo "D").
   - Em FATURA DE CARTÃO DE CRÉDITO: extraia todas as compras e parcelamentos como "expense" (mantendo indicação de parcela na descrição, ex.: "Mercado Livre (3/10)"), estornos/descontos na fatura como "income", e IGNORE linhas de pagamento da fatura anterior ("Pagamento recebido", "Crédito de fatura") e resumo "Total da fatura".
   - Para cada lançamento real, leia **TODAS as sublinhas e detalhes complementares** exibidos abaixo/ao lado da transação (nome completo do destinatário ou remetente, CPF/CNPJ mesmo mascarado ex.: `•••.123.456-••`, banco/instituição de destino ou origem, agência/conta, horário ou código de autenticação):
     - "transaction_date": Data YYYY-MM-DD (complete com o ano do cabeçalho caso a linha mostre apenas DD/MM).
     - "description": Descrição clara e informativa INCLUINDO o nome do destinatário/remetente ou estabelecimento (ex.: "Pix enviado — Maria Aparecida Silva", "Pix recebido — João Pedro", "Mercado Livre (3/10)"). NUNCA deixe apenas "Transferência enviada pelo Pix" sem o nome se o nome estiver no PDF! Máximo 140 caracteres.
     - "counterparty_name": Nome exato do destinatário/beneficiário (em saídas), remetente/pagador (em entradas) ou estabelecimento comercial (ex.: "Maria Aparecida Silva", "Supermercado Assaí", "Cemig Distribuição SA"). Retorne "" somente se realmente não constar no documento.
     - "counterparty_document": CPF ou CNPJ do destinatário/remetente conforme impresso (inclusive parcial/mascarado como `•••.123.456-••` ou `12.345.678/0001-99`), ou "" se não constar.
     - "counterparty_bank": Banco ou instituição de origem/destino da contraparte (ex.: "Itaú", "Nubank", "Banco do Brasil", "Caixa", "Bradesco", "Inter"), ou "" se não constar.
     - "payment_method": Meio/forma da movimentação ("Pix", "TED", "DOC", "Boleto", "Cartão de Débito", "Cartão de Crédito", "Transferência", "Débito Automático", "Saque", "Rendimento", "Tarifa / Encargo").
     - "statement_details": Complemento completo da linha e sublinhas do extrato (histórico completo, horário, banco/agência/conta, documento ou referência, máx. 350 caracteres).
     - "amount": Valor POSITIVO em reais (número decimal > 0, ex.: 142.85).
     - "type": "income" ou "expense".
     - "category_id": Escolha o "id" mais adequado da lista abaixo (ou "" se incerto):
{$catListText}
10. "warning": Mensagem curta em português se o PDF parecer cortado ou parcialmente ilegível (ou "" se estiver completo).
PROMPT;

    $geminiUrl = sprintf(
        'https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent',
        rawurlencode($geminiModel)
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
                                'counterparty_name' => ['type' => 'STRING'],
                                'counterparty_document' => ['type' => 'STRING'],
                                'counterparty_bank' => ['type' => 'STRING'],
                                'payment_method' => ['type' => 'STRING'],
                                'statement_details' => ['type' => 'STRING'],
                                'amount' => ['type' => 'NUMBER'],
                                'type' => ['type' => 'STRING', 'enum' => ['income', 'expense']],
                                'category_id' => ['type' => 'STRING'],
                            ],
                            'required' => [
                                'transaction_date',
                                'description',
                                'counterparty_name',
                                'counterparty_document',
                                'counterparty_bank',
                                'payment_method',
                                'statement_details',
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

    $geminiRes = httpJsonRequest(
        'POST',
        $geminiUrl,
        ['Content-Type: application/json', 'x-goog-api-key: ' . $geminiKey],
        $geminiPayload,
        60
    );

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
        $counterpartyName = mb_substr(trim((string) ($item['counterparty_name'] ?? '')), 0, 100);
        $counterpartyDoc = mb_substr(trim((string) ($item['counterparty_document'] ?? '')), 0, 40);
        $counterpartyBank = mb_substr(trim((string) ($item['counterparty_bank'] ?? '')), 0, 60);
        $paymentMethod = mb_substr(trim((string) ($item['payment_method'] ?? '')), 0, 40);
        $statementDetails = mb_substr(trim((string) ($item['statement_details'] ?? '')), 0, 400);

        $desc = trim((string) ($item['description'] ?? ''));
        if (
            $desc !== '' &&
            preg_match(
                '/^(?:saldo(?:\s+(?:anterior|inicial|final|do\s+dia|dispon[ií]vel|em\s+conta|bloqueado|atual|total|parcial))?|s\s+a\s+l\s+d\s+o|total\s+(?:de\s+)?(?:entradas|sa[ií]das|cr[eé]ditos|d[eé]bitos)|limite\s+cheque\s+especial|cheque\s+especial)\b/iu',
                $desc
            )
        ) {
            continue;
        }
        if ($desc === '') {
            $desc = $type === 'income' ? 'Crédito em conta' : 'Débito em conta';
        }
        if (
            $counterpartyName !== '' &&
            mb_stripos($desc, $counterpartyName) === false
        ) {
            $desc .= ' — ' . $counterpartyName;
        }
        $desc = mb_substr($desc, 0, 140);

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
            'counterparty_name' => $counterpartyName,
            'counterparty_document' => $counterpartyDoc,
            'counterparty_bank' => $counterpartyBank,
            'payment_method' => $paymentMethod,
            'statement_details' => $statementDetails,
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
