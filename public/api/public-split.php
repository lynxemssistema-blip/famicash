<?php
declare(strict_types=1);

/**
 * FamiCash — Resumo Público Somente-Leitura do Rateio de Grupo (para Convidados)
 * Expõe apenas nomes parciais, valores do rateio e transferências sugeridas com Pix Copia e Cola.
 * NUNCA expõe e-mails, saldos bancários privados ou contas pessoais.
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

function buildPublicShortName(string $fullName): string
{
    $clean = trim(preg_replace('/\s+/', ' ', $fullName) ?? '');
    if ($clean === '') return 'Integrante';
    $parts = explode(' ', $clean);
    if (count($parts) === 1) return mb_substr($parts[0], 0, 24);
    return $parts[0] . ' ' . mb_strtoupper(mb_substr($parts[count($parts) - 1], 0, 1)) . '.';
}

try {
    $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    if (!checkFileRateLimit('public_split:' . $ip, 60, 300)) {
        http_response_code(429);
        echo json_encode(['error' => 'Muitas consultas seguidas. Aguarde alguns instantes.']);
        exit;
    }

    $token = trim((string) ($_GET['t'] ?? ''));
    if (!preg_match('/^[0-9a-f]{16,64}$/i', $token)) {
        http_response_code(400);
        echo json_encode(['error' => 'Link de rateio inválido.']);
        exit;
    }

    $config = loadAppConfig();
    $grpRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/family_groups?public_split_token=eq.' . rawurlencode($token)
            . '&space_kind=eq.group&select=id,name,group_mode,event_date,invite_code&limit=1'
    );

    $group = is_array($grpRes['body'][0] ?? null) ? $grpRes['body'][0] : null;
    if (!$group) {
        http_response_code(404);
        echo json_encode(['error' => 'Rateio não encontrado ou link revogado pelo administrador.']);
        exit;
    }

    $groupId = (string) $group['id'];

    $memRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/family_members?group_id=eq.' . rawurlencode($groupId)
            . '&select=user_id,role,profiles:user_id(id,full_name,pix_key_type,pix_key,pix_city)'
    );

    $membersById = [];
    if (is_array($memRes['body'])) {
        foreach ($memRes['body'] as $row) {
            $prof = is_array($row['profiles'] ?? null) ? $row['profiles'] : null;
            $uid = (string) ($row['user_id'] ?? '');
            if ($uid === '') continue;
            $membersById[$uid] = [
                'user_id' => $uid,
                'short_name' => buildPublicShortName((string) ($prof['full_name'] ?? 'Integrante')),
                'pix_key_type' => $prof['pix_key_type'] ?? null,
                'pix_key' => $prof['pix_key'] ?? null,
                'pix_city' => $prof['pix_city'] ?? null,
            ];
        }
    }

    $txRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/transactions?group_id=eq.' . rawurlencode($groupId)
            . '&type=eq.expense&is_settlement=eq.false&split_mode=neq.none'
            . '&select=id,user_id,paid_by_user_id,amount,description,transaction_date,split_mode&order=transaction_date.desc,created_at.desc&limit=200'
    );
    $transactions = is_array($txRes['body']) ? $txRes['body'] : [];

    $splitsRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/transaction_splits?group_id=eq.' . rawurlencode($groupId)
            . '&select=transaction_id,user_id,share_amount'
    );
    $splits = is_array($splitsRes['body']) ? $splitsRes['body'] : [];

    $settlementsRes = supabaseAdminRequest(
        $config,
        'GET',
        '/rest/v1/group_settlements?group_id=eq.' . rawurlencode($groupId)
            . '&status=eq.paid&select=from_user_id,to_user_id,amount,paid_at'
    );
    $settlements = is_array($settlementsRes['body']) ? $settlementsRes['body'] : [];

    $splitsByTx = [];
    foreach ($splits as $sp) {
        $tid = (string) ($sp['transaction_id'] ?? '');
        if ($tid !== '') {
            $splitsByTx[$tid][] = $sp;
        }
    }

    $paidCents = [];
    $shareCents = [];
    $settledOutCents = [];
    $settledInCents = [];
    foreach (array_keys($membersById) as $uid) {
        $paidCents[$uid] = 0;
        $shareCents[$uid] = 0;
        $settledOutCents[$uid] = 0;
        $settledInCents[$uid] = 0;
    }

    $publicExpenses = [];
    $totalExpenseCents = 0;

    foreach ($transactions as $tx) {
        $tid = (string) ($tx['id'] ?? '');
        $txSplits = $splitsByTx[$tid] ?? [];
        if (count($txSplits) === 0) continue;

        $payerId = (string) ($tx['paid_by_user_id'] ?: $tx['user_id']);
        $cents = (int) round(((float) ($tx['amount'] ?? 0)) * 100);
        if ($cents <= 0) continue;

        $totalExpenseCents += $cents;
        $paidCents[$payerId] = ($paidCents[$payerId] ?? 0) + $cents;
        foreach ($txSplits as $sp) {
            $suid = (string) ($sp['user_id'] ?? '');
            $sc = (int) round(((float) ($sp['share_amount'] ?? 0)) * 100);
            $shareCents[$suid] = ($shareCents[$suid] ?? 0) + $sc;
        }

        $publicExpenses[] = [
            'id' => $tid,
            'description' => (string) ($tx['description'] ?? ''),
            'amount' => round($cents / 100, 2),
            'date' => (string) ($tx['transaction_date'] ?? ''),
            'payer_name' => $membersById[$payerId]['short_name'] ?? 'Integrante',
            'participants_count' => count($txSplits),
        ];
    }

    foreach ($settlements as $st) {
        $sc = (int) round(((float) ($st['amount'] ?? 0)) * 100);
        if ($sc <= 0) continue;
        $from = (string) ($st['from_user_id'] ?? '');
        $to = (string) ($st['to_user_id'] ?? '');
        $settledOutCents[$from] = ($settledOutCents[$from] ?? 0) + $sc;
        $settledInCents[$to] = ($settledInCents[$to] ?? 0) + $sc;
    }

    $memberBalances = [];
    $creditors = [];
    $debtors = [];

    foreach ($membersById as $uid => $meta) {
        $p = $paidCents[$uid] ?? 0;
        $sh = $shareCents[$uid] ?? 0;
        $out = $settledOutCents[$uid] ?? 0;
        $in = $settledInCents[$uid] ?? 0;
        $net = $p - $sh + $out - $in;

        $memberBalances[] = [
            'user_id' => $uid,
            'short_name' => $meta['short_name'],
            'paid' => round($p / 100, 2),
            'share' => round($sh / 100, 2),
            'net_balance' => round($net / 100, 2),
            'has_pix' => !empty($meta['pix_key']),
        ];

        if ($net > 1) {
            $creditors[] = ['user_id' => $uid, 'cents' => $net];
        } elseif ($net < -1) {
            $debtors[] = ['user_id' => $uid, 'cents' => -$net];
        }
    }

    usort($creditors, fn($a, $b) => $b['cents'] <=> $a['cents']);
    usort($debtors, fn($a, $b) => $b['cents'] <=> $a['cents']);

    $transfers = [];
    $ci = 0;
    $di = 0;
    while ($ci < count($creditors) && $di < count($debtors)) {
        $pay = min($creditors[$ci]['cents'], $debtors[$di]['cents']);
        if ($pay > 1) {
            $fromId = $debtors[$di]['user_id'];
            $toId = $creditors[$ci]['user_id'];
            $toMeta = $membersById[$toId] ?? [];
            $transfers[] = [
                'from_name' => $membersById[$fromId]['short_name'] ?? 'Integrante',
                'to_name' => $toMeta['short_name'] ?? 'Integrante',
                'amount' => round($pay / 100, 2),
                'to_pix_key_type' => $toMeta['pix_key_type'] ?? null,
                'to_pix_key' => $toMeta['pix_key'] ?? null,
                'to_pix_city' => $toMeta['pix_city'] ?? null,
            ];
        }
        $creditors[$ci]['cents'] -= $pay;
        $debtors[$di]['cents'] -= $pay;
        if ($creditors[$ci]['cents'] <= 1) $ci++;
        if ($debtors[$di]['cents'] <= 1) $di++;
    }

    http_response_code(200);
    echo json_encode([
        'ok' => true,
        'group' => [
            'name' => (string) ($group['name'] ?? 'Grupo FamiCash'),
            'group_mode' => (string) ($group['group_mode'] ?? 'continuous'),
            'event_date' => $group['event_date'] ?? null,
            'invite_code' => (string) ($group['invite_code'] ?? ''),
        ],
        'total_split_expenses' => round($totalExpenseCents / 100, 2),
        'expenses_count' => count($publicExpenses),
        'expenses' => $publicExpenses,
        'member_balances' => $memberBalances,
        'transfers' => $transfers,
    ]);
} catch (Throwable $e) {
    error_log('FamiCash public-split error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => 'Não foi possível carregar o resumo público do rateio.']);
}
