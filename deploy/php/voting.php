<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/risk_engine.php';
require_once __DIR__ . '/snapshot.php';

class PdoomHttpException extends RuntimeException
{
    public int $statusCode;
    public string $errorCode;

    public function __construct(int $statusCode, string $errorCode, string $message)
    {
        parent::__construct($message);
        $this->statusCode = $statusCode;
        $this->errorCode = $errorCode;
    }
}

function pdoom_slugify_group(string $text): string
{
    $lower = mb_strtolower(trim($text), 'UTF-8');
    $trans = @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $lower);
    if ($trans !== false) {
        $lower = $trans;
    }
    $clean = preg_replace('/[^a-z0-9]+/', '-', $lower) ?? '';
    $clean = trim($clean, '-');
    $clean = substr($clean, 0, 36);
    return $clean !== '' ? $clean : 'groep-' . dechex(time());
}

function pdoom_list_groups(PDO $db): array
{
    $rows = $db->query("
        SELECT slug FROM vote_groups
        ORDER BY (slug = 'algemeen') DESC, id ASC
    ")->fetchAll();
    $out = [];
    foreach ($rows as $r) {
        $g = pdoom_get_group_with_stats($db, (string) $r['slug']);
        if ($g !== null) {
            $out[] = $g;
        }
    }
    return $out;
}

function pdoom_get_group_with_stats(PDO $db, string $slug): ?array
{
    $st = $db->prepare('SELECT * FROM vote_groups WHERE slug = ?');
    $st->execute([$slug]);
    if (!$st->fetch()) {
        return null;
    }
    $state = pdoom_compute_live_state($db, $slug);
    return array_merge($state['group'], [
        'votes' => $state['votes'],
        'themes' => $state['themes'],
        'drivers' => $state['drivers'],
        'cox' => $state['cox'],
        'bayes' => $state['bayes'],
    ]);
}

function pdoom_create_group(PDO $db, array $input): array
{
    $title = trim((string) ($input['title'] ?? ''));
    if ($title === '') {
        throw new PdoomHttpException(400, 'INVALID_TITLE', 'Geef een groepsnaam in.');
    }

    $rawSlug = trim((string) ($input['slug'] ?? ''));
    $resolvedSlug = pdoom_slugify_group($rawSlug !== '' ? $rawSlug : $title);

    $dup = $db->prepare('SELECT id FROM vote_groups WHERE slug = ?');
    $dup->execute([$resolvedSlug]);
    if ($dup->fetch()) {
        throw new PdoomHttpException(409, 'GROUP_EXISTS', "Groep '{$resolvedSlug}' bestaat al.");
    }

    $n0Val = null;
    $rawN0 = $input['priorN0Override'] ?? ($input['prior_n0_override'] ?? null);
    if ($rawN0 !== null && $rawN0 !== '') {
        if (!is_numeric($rawN0)) {
            throw new PdoomHttpException(400, 'INVALID_PRIOR', 'Ongeldig prior-gewicht N0.');
        }
        $n0Val = (int) round(max(5, min(500, (float) $rawN0)));
    }

    $emptyVotes = json_encode(['ja' => 0, 'nee' => 0, 'm_regie' => 0, 'm_zoo' => 0, 'm_mier' => 0]);
    $ins = $db->prepare('
        INSERT INTO vote_groups (slug, title, prior_n0_override, seed_votes_json, seed_themes_json)
        VALUES (?, ?, ?, ?, ?)
    ');
    $ins->execute([$resolvedSlug, $title, $n0Val, $emptyVotes, '{}']);
    return pdoom_get_group_with_stats($db, $resolvedSlug) ?? [];
}

function pdoom_get_voter_status(PDO $db, string $groupSlug, ?string $voterTokenHash, ?int $nowMs = null): array
{
    $now = $nowMs ?? (int) round(microtime(true) * 1000);
    $st = $db->prepare('SELECT id, slug FROM vote_groups WHERE slug = ?');
    $st->execute([$groupSlug]);
    $group = $st->fetch();
    if (!$group) {
        $st->execute(['algemeen']);
        $group = $st->fetch();
    }

    if (!$group || !$voterTokenHash) {
        return [
            'hasVoted' => false,
            'canEdit' => true,
            'isCoolingDown' => false,
            'remainingEditMs' => 0,
            'record' => null,
        ];
    }

    $rowSt = $db->prepare('
        SELECT pv.*, t.slug AS top_theme_slug
        FROM public_votes pv
        LEFT JOIN themes t ON t.id = pv.top_theme_id
        WHERE pv.vote_group_id = ? AND pv.voter_token_hash = ?
        ORDER BY pv.created_at DESC
        LIMIT 1
    ');
    $rowSt->execute([(int) $group['id'], $voterTokenHash]);
    $row = $rowSt->fetch();

    if (!$row) {
        return [
            'hasVoted' => false,
            'canEdit' => true,
            'isCoolingDown' => false,
            'remainingEditMs' => 0,
            'record' => null,
        ];
    }

    $ageMs = $now - (int) $row['created_at'];
    $inEditWindow = $ageMs <= PDOOM_MODEL['editWindowMs'];
    $isCoolingDown = $ageMs > PDOOM_MODEL['editWindowMs'] && $ageMs < PDOOM_MODEL['cooldownMs'];
    $pastCooldown = $ageMs >= PDOOM_MODEL['cooldownMs'];

    return [
        'hasVoted' => !$pastCooldown,
        'canEdit' => $inEditWindow || $pastCooldown,
        'isCoolingDown' => $isCoolingDown,
        'remainingEditMs' => $inEditWindow ? max(0, PDOOM_MODEL['editWindowMs'] - $ageMs) : 0,
        'record' => [
            'vote' => $row['vote'],
            'survivalScenario' => $row['survival_scenario'] ?: null,
            'topThemeId' => $row['top_theme_slug'] ?: null,
            'createdAt' => (int) $row['created_at'],
            'updatedAt' => (int) $row['updated_at'],
        ],
    ];
}

function pdoom_cast_vote(PDO $db, array $input): array
{
    $honeypot = trim((string) ($input['honeypot'] ?? ''));
    if ($honeypot !== '') {
        throw new PdoomHttpException(422, 'HONEYPOT', 'Geautomatiseerde inzending geblokkeerd (honeypot).');
    }

    $vote = (string) ($input['vote'] ?? '');
    if ($vote !== 'ja' && $vote !== 'nee') {
        throw new PdoomHttpException(400, 'INVALID_VOTE', "Kies 'ja' of 'nee'.");
    }

    $groupSlug = trim((string) ($input['groupSlug'] ?? ($input['vote_group_slug'] ?? ($input['group'] ?? 'algemeen'))));
    if ($groupSlug === '') {
        $groupSlug = 'algemeen';
    }

    $grpSt = $db->prepare('SELECT * FROM vote_groups WHERE slug = ?');
    $grpSt->execute([$groupSlug]);
    $group = $grpSt->fetch();
    if (!$group) {
        throw new PdoomHttpException(404, 'GROUP_NOT_FOUND', "Stemgroep '{$groupSlug}' bestaat niet.");
    }

    $rawScenario = $input['survivalScenario'] ?? ($input['survival_scenario'] ?? null);
    $cleanScenario = ($vote === 'nee' && in_array($rawScenario, ['regie', 'zoo', 'mier'], true))
        ? (string) $rawScenario
        : null;

    $rawTheme = $input['topThemeId'] ?? ($input['top_theme_id'] ?? null);
    $themeId = pdoom_resolve_theme_id($db, $rawTheme);

    $tokenHash = (string) ($input['voterTokenHash'] ?? pdoom_hash_token('anon'));
    $ipPrefixHash = $input['ipPrefixHash'] ?? null;
    $ts = (int) ($input['nowMs'] ?? round(microtime(true) * 1000));
    $bypassBurst = !empty($input['bypassBurst']);

    $exSt = $db->prepare('
        SELECT * FROM public_votes
        WHERE vote_group_id = ? AND voter_token_hash = ?
        ORDER BY created_at DESC
        LIMIT 1
    ');
    $exSt->execute([(int) $group['id'], $tokenHash]);
    $existing = $exSt->fetch();

    $edited = false;
    $remainingEditMs = PDOOM_MODEL['editWindowMs'];
    $savedId = null;

    if ($existing) {
        $ageMs = $ts - (int) $existing['created_at'];
        if ($ageMs > PDOOM_MODEL['editWindowMs'] && $ageMs < PDOOM_MODEL['cooldownMs']) {
            $hoursLeft = (int) ceil((PDOOM_MODEL['cooldownMs'] - $ageMs) / (60 * 60 * 1000));
            throw new PdoomHttpException(
                429,
                'COOLDOWN',
                "Je hebt al gestemd in '{$group['title']}'. Over {$hoursLeft}u kan je opnieuw stemmen."
            );
        }
        if ($ageMs <= PDOOM_MODEL['editWindowMs']) {
            $nextThemeId = $themeId ?? ($existing['top_theme_id'] !== null ? (int) $existing['top_theme_id'] : null);
            $upd = $db->prepare('
                UPDATE public_votes
                SET vote = ?, survival_scenario = ?, top_theme_id = ?, updated_at = ?
                WHERE id = ?
            ');
            $upd->execute([$vote, $cleanScenario, $nextThemeId, $ts, (int) $existing['id']]);
            $edited = true;
            $remainingEditMs = max(0, PDOOM_MODEL['editWindowMs'] - $ageMs);
            $savedId = (int) $existing['id'];
        }
    }

    if (!$edited) {
        if (!$bypassBurst && $ipPrefixHash) {
            $oneHourAgo = $ts - 60 * 60 * 1000;
            $bSt = $db->prepare('SELECT COUNT(*) FROM public_votes WHERE ip_prefix_hash = ? AND created_at >= ?');
            $bSt->execute([$ipPrefixHash, $oneHourAgo]);
            $burstCount = (int) $bSt->fetchColumn();
            if ($burstCount >= PDOOM_MODEL['burstMaxPerHour']) {
                throw new PdoomHttpException(
                    429,
                    'BURST_LIMIT',
                    'Tijdelijke klas-burstlimiet bereikt (max 60 stemmen/uur per netwerk).'
                );
            }
        }

        $ins = $db->prepare('
            INSERT INTO public_votes (
              vote_group_id, top_theme_id, vote, survival_scenario,
              voter_token_hash, ip_prefix_hash, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ');
        $ins->execute([
            (int) $group['id'],
            $themeId,
            $vote,
            $cleanScenario,
            $tokenHash,
            $ipPrefixHash,
            $ts,
            $ts,
        ]);
        $savedId = (int) $db->lastInsertId();
    }

    $rowSt = $db->prepare('
        SELECT pv.*, t.slug AS top_theme_slug
        FROM public_votes pv
        LEFT JOIN themes t ON t.id = pv.top_theme_id
        WHERE pv.id = ?
    ');
    $rowSt->execute([$savedId]);
    $savedRow = $rowSt->fetch();

    pdoom_refresh_today_snapshot($db);
    $liveState = pdoom_compute_live_state($db, $groupSlug);

    return [
        'ok' => true,
        'edited' => $edited,
        'group' => $liveState['group'],
        'votes' => $liveState['votes'],
        'bayes' => $liveState['bayes'],
        'cox' => $liveState['cox'],
        'voterStatus' => [
            'hasVoted' => true,
            'canEdit' => true,
            'isCoolingDown' => false,
            'remainingEditMs' => $remainingEditMs,
            'record' => $savedRow ? [
                'vote' => $savedRow['vote'],
                'survivalScenario' => $savedRow['survival_scenario'] ?: null,
                'topThemeId' => $savedRow['top_theme_slug'] ?: null,
                'createdAt' => (int) $savedRow['created_at'],
                'updatedAt' => (int) $savedRow['updated_at'],
            ] : null,
        ],
    ];
}

function pdoom_simulate_classroom_batch(PDO $db, string $groupSlug = 'algemeen', int $count = 18): array
{
    $safeCount = max(1, min(60, $count));
    $themes = ['takeover', 'misalignment', 'capabilities', 'policies', 'lab_race', 'rsi', 'cybersecurity', 'cbrn'];
    $scenarios = ['regie', 'zoo', 'mier'];
    $now = (int) round(microtime(true) * 1000);

    for ($i = 0; $i < $safeCount; $i++) {
        $isJa = mt_rand(0, 1000) / 1000.0 < 0.34;
        $vote = $isJa ? 'ja' : 'nee';
        $scenario = $isJa ? null : $scenarios[array_rand($scenarios)];
        $theme = $themes[array_rand($themes)];
        $synToken = pdoom_hash_token('sim_' . $groupSlug . '_' . $now . '_' . $i . '_' . bin2hex(random_bytes(4)));
        pdoom_cast_vote($db, [
            'groupSlug' => $groupSlug,
            'vote' => $vote,
            'survivalScenario' => $scenario,
            'topThemeId' => $theme,
            'voterTokenHash' => $synToken,
            'ipPrefixHash' => null,
            'honeypot' => '',
            'nowMs' => $now + $i,
            'bypassBurst' => true,
        ]);
    }

    $liveState = pdoom_compute_live_state($db, $groupSlug);
    return [
        'ok' => true,
        'simulatedCount' => $safeCount,
        'group' => $liveState['group'],
        'votes' => $liveState['votes'],
        'bayes' => $liveState['bayes'],
    ];
}

function pdoom_resolve_voter_hash(array $body, bool $issueCookieIfMissing, string $cookiePath = '/'): ?string
{
    $hdr = $_SERVER['HTTP_X_PDOOM_VOTER_HASH'] ?? ($_SERVER['REDIRECT_HTTP_X_PDOOM_VOTER_HASH'] ?? '');
    if (is_string($hdr) && trim($hdr) !== '') {
        return trim($hdr);
    }
    $bodyHash = $body['voter_token_hash'] ?? ($body['voterTokenHash'] ?? '');
    if (is_string($bodyHash) && trim($bodyHash) !== '') {
        return trim($bodyHash);
    }
    $token = $_COOKIE['pdoom_voter_token'] ?? '';
    if ($token === '' && $issueCookieIfMissing) {
        $token = pdoom_generate_voter_token();
        setcookie('pdoom_voter_token', $token, [
            'expires' => time() + 31536000,
            'path' => $cookiePath !== '' ? $cookiePath : '/',
            'secure' => (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'),
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }
    return $token !== '' ? pdoom_hash_token($token) : null;
}

function pdoom_resolve_ip_prefix_hash(): ?string
{
    $forwarded = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '';
    $rawIp = $forwarded !== '' ? trim(explode(',', $forwarded)[0]) : trim((string) ($_SERVER['REMOTE_ADDR'] ?? ''));
    if ($rawIp === '') {
        return null;
    }
    $cleaned = preg_replace('/^::ffff:/i', '', $rawIp) ?? $rawIp;
    $prefix = $cleaned;
    if (str_contains($cleaned, '.')) {
        $parts = explode('.', $cleaned);
        if (count($parts) === 4) {
            $prefix = "{$parts[0]}.{$parts[1]}.{$parts[2]}.0/24";
        }
    } elseif (str_contains($cleaned, ':')) {
        $segs = array_slice(explode(':', $cleaned), 0, 3);
        $prefix = implode(':', $segs) . '::/48';
    }
    return substr(hash('sha256', $prefix), 0, 24);
}
