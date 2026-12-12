<?php
declare(strict_types=1);

const PDOOM_MODEL = [
    'horizonYears' => 10,
    'baseYear' => 2026,
    'pRegie0' => 0.35,
    'shares' => [
        'zoo' => 22.0 / 65.0,
        'mier' => 18.0 / 65.0,
        'doom' => 25.0 / 65.0,
    ],
    'betaK' => 0.25,
    'betaG' => 0.20,
    'priorN0' => 50,
    'editWindowMs' => 600000,
    'cooldownMs' => 86400000,
    'burstMaxPerHour' => 60,
];

function pdoom_lambda0_total(): float
{
    return -log(PDOOM_MODEL['pRegie0']) / PDOOM_MODEL['horizonYears'];
}

function pdoom_lambda0_map(): array
{
    $l0 = pdoom_lambda0_total();
    return [
        'zoo' => $l0 * PDOOM_MODEL['shares']['zoo'],
        'mier' => $l0 * PDOOM_MODEL['shares']['mier'],
        'doom' => $l0 * PDOOM_MODEL['shares']['doom'],
    ];
}

function pdoom_get_governance_level(float $p5Doom, float $p5Zoo, float $t50): array
{
    if ($p5Doom >= 0.20 || $t50 < 5.0) {
        return [
            'code' => 'red',
            'label' => 'STATUS: ROOD · NOODREM / PAUZE',
            'shortLabel' => 'ROOD · NOODREM',
            'description' => 'Kritiek risicovenster: P_5j(doom) >= 20% of T50 < 5.0 jaar.',
        ];
    }
    if ($p5Doom >= 0.10 || $p5Zoo >= 0.12) {
        return [
            'code' => 'orange',
            'label' => 'STATUS: ORANJE · AUDIT-PLICHT',
            'shortLabel' => 'ORANJE · AUDIT-PLICHT',
            'description' => 'Verhoogde waakzaamheid: verplichte onafhankelijke audits en nalevingstoezicht.',
        ];
    }
    return [
        'code' => 'green',
        'label' => 'STATUS: GROEN · WAAKZAAM',
        'shortLabel' => 'GROEN · WAAKZAAM',
        'description' => 'Risico binnen voorlopig beheersbare bandbreedte op 5-jaarsvenster.',
    ];
}

function pdoom_log_gamma(float $z): float
{
    $c = [
        76.18009172947146,
        -86.50532032941677,
        24.01409824083091,
        -1.231739572450155,
        0.001208650973866179,
        -0.000005395239384953,
    ];
    $x = $z;
    $y = $z;
    $tmp = $x + 5.5;
    $tmp -= ($x + 0.5) * log($tmp);
    $ser = 1.000000000190015;
    for ($j = 0; $j < 6; $j++) {
        $y += 1.0;
        $ser += $c[$j] / $y;
    }
    return -$tmp + log((2.5066282746310005 * $ser) / $x);
}

function pdoom_betacf(float $a, float $b, float $x): float
{
    $maxIt = 100;
    $eps = 3e-7;
    $fpMin = 1e-30;
    $qab = $a + $b;
    $qap = $a + 1.0;
    $qam = $a - 1.0;
    $c = 1.0;
    $d = 1.0 - ($qab * $x) / $qap;
    if (abs($d) < $fpMin) {
        $d = $fpMin;
    }
    $d = 1.0 / $d;
    $h = $d;

    for ($m = 1; $m <= $maxIt; $m++) {
        $m2 = 2 * $m;
        $aa = ($m * ($b - $m) * $x) / (($qam + $m2) * ($a + $m2));
        $d = 1.0 + $aa * $d;
        if (abs($d) < $fpMin) {
            $d = $fpMin;
        }
        $c = 1.0 + $aa / $c;
        if (abs($c) < $fpMin) {
            $c = $fpMin;
        }
        $d = 1.0 / $d;
        $h *= $d * $c;

        $aa = (-($a + $m) * ($qab + $m) * $x) / (($a + $m2) * ($qap + $m2));
        $d = 1.0 + $aa * $d;
        if (abs($d) < $fpMin) {
            $d = $fpMin;
        }
        $c = 1.0 + $aa / $c;
        if (abs($c) < $fpMin) {
            $c = $fpMin;
        }
        $d = 1.0 / $d;
        $del = $d * $c;
        $h *= $del;
        if (abs($del - 1.0) < $eps) {
            break;
        }
    }
    return $h;
}

function pdoom_beta_cdf(float $x, float $a, float $b): float
{
    if ($x <= 0.0) {
        return 0.0;
    }
    if ($x >= 1.0) {
        return 1.0;
    }
    $bt = exp(
        pdoom_log_gamma($a + $b) - pdoom_log_gamma($a) - pdoom_log_gamma($b)
        + $a * log($x) + $b * log(1.0 - $x)
    );
    if ($x < ($a + 1.0) / ($a + $b + 2.0)) {
        return ($bt * pdoom_betacf($a, $b, $x)) / $a;
    }
    return 1.0 - ($bt * pdoom_betacf($b, $a, 1.0 - $x)) / $b;
}

function pdoom_beta_quantile(float $p, float $a, float $b): float
{
    if ($p <= 0.0) {
        return 0.0;
    }
    if ($p >= 1.0) {
        return 1.0;
    }
    if ($a <= 0.0) {
        return 0.0;
    }
    if ($b <= 0.0) {
        return 1.0;
    }
    $lo = 0.0;
    $hi = 1.0;
    for ($i = 0; $i < 60; $i++) {
        $mid = 0.5 * ($lo + $hi);
        $cdf = pdoom_beta_cdf($mid, $a, $b);
        if ($cdf < $p) {
            $lo = $mid;
        } else {
            $hi = $mid;
        }
    }
    return 0.5 * ($lo + $hi);
}

function pdoom_beta_interval90(float $alpha, float $beta): array
{
    $a = max(1e-6, $alpha);
    $b = max(1e-6, $beta);
    return [
        pdoom_beta_quantile(0.05, $a, $b),
        pdoom_beta_quantile(0.95, $a, $b),
    ];
}

function pdoom_compute_cox(array $z): array
{
    $l0 = pdoom_lambda0_map();
    $zGov = (float) ($z['gov'] ?? 0.0);
    $zZoo = (float) ($z['zoo'] ?? 0.0);
    $zMier = (float) ($z['mier'] ?? 0.0);
    $zDoom = (float) ($z['doom'] ?? 0.0);

    $lZoo = $l0['zoo'] * exp(PDOOM_MODEL['betaK'] * $zZoo - PDOOM_MODEL['betaG'] * $zGov);
    $lMier = $l0['mier'] * exp(PDOOM_MODEL['betaK'] * $zMier - PDOOM_MODEL['betaG'] * $zGov);
    $lDoom = $l0['doom'] * exp(PDOOM_MODEL['betaK'] * $zDoom - PDOOM_MODEL['betaG'] * $zGov);
    $L = $lZoo + $lMier + $lDoom;

    $pRegie = exp(-$L * PDOOM_MODEL['horizonYears']);
    $loss10 = 1.0 - $pRegie;
    $pZoo = ($lZoo / $L) * $loss10;
    $pMier = ($lMier / $L) * $loss10;
    $pDoom = ($lDoom / $L) * $loss10;

    $loss5 = 1.0 - exp(-$L * 5.0);
    $p5Zoo = ($lZoo / $L) * $loss5;
    $p5Doom = ($lDoom / $L) * $loss5;

    $t50 = log(2.0) / $L;
    $t05 = -log(0.95) / $L;
    $t95 = -log(0.05) / $L;

    return [
        'probs' => [
            'regie' => $pRegie,
            'zoo' => $pZoo,
            'mier' => $pMier,
            'doom' => $pDoom,
        ],
        'hazards' => [
            'zoo' => $lZoo,
            'mier' => $lMier,
            'doom' => $lDoom,
        ],
        'lambdaTotal' => $L,
        't50' => $t50,
        't05' => $t05,
        't95' => $t95,
        'p5Zoo' => $p5Zoo,
        'p5Doom' => $p5Doom,
        'kolmogorovSum' => $pRegie + $pZoo + $pMier + $pDoom,
        'govLevel' => pdoom_get_governance_level($p5Doom, $p5Zoo, $t50),
    ];
}

function pdoom_compute_bayes(array $coxResult, array $votes, ?float $n0 = null): array
{
    $prior = $n0 !== null ? $n0 : (float) PDOOM_MODEL['priorN0'];
    $nJa = (float) ($votes['ja'] ?? 0);
    $nNee = (float) ($votes['nee'] ?? 0);
    $sumVotes = $nJa + $nNee;
    $alphaTot = $prior + $sumVotes;

    $pDoomPost = ($prior * $coxResult['probs']['doom'] + $nJa) / $alphaTot;
    $pNotDoomPost = 1.0 - $pDoomPost;

    $mRegie = (float) ($votes['m_regie'] ?? 0);
    $mZoo = (float) ($votes['m_zoo'] ?? 0);
    $mMier = (float) ($votes['m_mier'] ?? 0);
    $mTot = $mRegie + $mZoo + $mMier;
    $m0 = $prior * (1.0 - $coxResult['probs']['doom']);

    $probs = [
        'regie' => $pNotDoomPost * ($prior * $coxResult['probs']['regie'] + $mRegie) / ($m0 + $mTot),
        'zoo' => $pNotDoomPost * ($prior * $coxResult['probs']['zoo'] + $mZoo) / ($m0 + $mTot),
        'mier' => $pNotDoomPost * ($prior * $coxResult['probs']['mier'] + $mMier) / ($m0 + $mTot),
        'doom' => $pDoomPost,
    ];

    $intervals = [];
    foreach (['regie', 'zoo', 'mier', 'doom'] as $k) {
        $alphaEff = $alphaTot * $probs[$k];
        $intervals[$k] = pdoom_beta_interval90($alphaEff, max(1e-6, $alphaTot - $alphaEff));
    }

    $lambdaPost = -log(max($probs['regie'], 0.001)) / PDOOM_MODEL['horizonYears'];
    $t50 = log(2.0) / $lambdaPost;
    $t05 = -log(0.95) / $lambdaPost;
    $t95 = -log(0.05) / $lambdaPost;

    $loss10 = max(1.0 - $probs['regie'], 1e-6);
    $loss5 = 1.0 - exp(-$lambdaPost * 5.0);
    $p5Zoo = ($probs['zoo'] / $loss10) * $loss5;
    $p5Doom = ($probs['doom'] / $loss10) * $loss5;

    return [
        'probs' => $probs,
        'intervals' => $intervals,
        'lambdaTotal' => $lambdaPost,
        't50' => $t50,
        't05' => $t05,
        't95' => $t95,
        'p5Zoo' => $p5Zoo,
        'p5Doom' => $p5Doom,
        'sumVotes' => (int) $sumVotes,
        'kolmogorovSum' => $probs['regie'] + $probs['zoo'] + $probs['mier'] + $probs['doom'],
        'govLevel' => pdoom_get_governance_level($p5Doom, $p5Zoo, $t50),
    ];
}

function pdoom_compute_drivers_from_events(
    array $events,
    array $baselineDrivers,
    string $referenceDateIso,
    array $seedIds,
    array $milestones = []
): array {
    $seedSet = array_flip($seedIds);
    $refTs = strtotime($referenceDateIso);
    if ($refTs === false) {
        $refTs = time();
    }

    $delta = ['gov' => 0.0, 'zoo' => 0.0, 'mier' => 0.0, 'doom' => 0.0];
    $milestoneDelta = ['gov' => 0.0, 'zoo' => 0.0, 'mier' => 0.0, 'doom' => 0.0];
    $drivers = ['gov', 'zoo', 'mier', 'doom'];
    $secPerDay = 86400.0;
    $sigmaMin = 1.5;

    foreach ($milestones as $m) {
        if (empty($m) || (isset($m['is_active']) && ((int) $m['is_active'] === 0 || $m['is_active'] === false))) {
            continue;
        }
        $rawDate = (string) ($m['occurred_on'] ?? '');
        if ($rawDate !== '') {
            $mDate = strlen($rawDate) === 7 ? $rawDate . '-01T00:00:00Z' : $rawDate;
            $mTs = strtotime($mDate);
            if ($mTs !== false && $mTs > $refTs) {
                continue;
            }
        }
        foreach ($drivers as $d) {
            $milestoneDelta[$d] += (float) ($m['d_' . $d] ?? 0.0);
        }
    }

    foreach ($events as $ev) {
        $idKey = (string) ($ev['id'] ?? $ev['slug'] ?? '');
        $slugKey = (string) ($ev['slug'] ?? '');
        $isSeed = ($idKey !== '' && isset($seedSet[$idKey])) || ($slugKey !== '' && isset($seedSet[$slugKey]));
        if ($isSeed && empty($ev['updatedFromSeed'])) {
            continue;
        }

        $evStr = (string) ($ev['published_at'] ?? $ev['occurred_at'] ?? '');
        $evTs = strtotime($evStr);
        $ageDays = $evTs === false ? INF : ($refTs - $evTs) / $secPerDay;
        $isLive = !empty($ev['is_live']);
        if ($isLive && $ageDays > 90.0) {
            $fetchedTs = !empty($ev['fetched_at']) ? strtotime((string) $ev['fetched_at']) : false;
            $ageDays = $fetchedTs === false ? 0.0 : ($refTs - $fetchedTs) / $secPerDay;
            if ($ageDays > 90.0) {
                $ageDays = 0.0;
            }
        }
        if ($ageDays > 90.0 || $ageDays < -1.0) {
            continue;
        }

        $decay = pow(0.5, max(0.0, $ageDays) / 30.0);
        $confScore = isset($ev['confidence']) ? (float) $ev['confidence'] : 1.0;
        $srcWeight = isset($ev['max_source_weight']) ? (float) $ev['max_source_weight'] : 0.5;
        $scores = $ev['scores'] ?? [];

        foreach ($drivers as $d) {
            $s = isset($scores[$d]) ? (float) $scores[$d] : (float) ($ev[$d . '_score'] ?? 0.0);
            $delta[$d] += $s * $confScore * $srcWeight * $decay;
        }
    }

    $out = [];
    foreach ($drivers as $d) {
        $raw = (float) ($baselineDrivers[$d] ?? 0.0) + $milestoneDelta[$d] + $delta[$d] / $sigmaMin;
        $clamped = max(-3.5, min(3.5, $raw));
        $out[$d] = round($clamped * 100.0) / 100.0;
    }
    return $out;
}

function pdoom_imul32(int $a, int $b): int
{
    $a &= 0xFFFFFFFF;
    $b &= 0xFFFFFFFF;
    $ah = ($a >> 16) & 0xFFFF;
    $al = $a & 0xFFFF;
    $bh = ($b >> 16) & 0xFFFF;
    $bl = $b & 0xFFFF;
    $res = (($al * $bl) + ((($ah * $bl + $al * $bh) << 16) & 0xFFFFFFFF)) & 0xFFFFFFFF;
    if ($res & 0x80000000) {
        return $res - 0x100000000;
    }
    return $res;
}

function pdoom_u32(int $v): int
{
    return $v & 0xFFFFFFFF;
}

/**
 * Exact 32-bit JS-compatible voter token hash matching src/shared/risk-engine.js hashToken().
 */
function pdoom_hash_token(string $input): string
{
    $len = strlen($input);
    $h1 = 0xdeadbeef ^ $len;
    $h2 = 0x41c6ce57 ^ $len;
    for ($i = 0; $i < $len; $i++) {
        $ch = ord($input[$i]);
        $h1 = pdoom_imul32($h1 ^ $ch, 2654435761);
        $h2 = pdoom_imul32($h2 ^ $ch, 1597334677);
    }
    $h1 = pdoom_imul32($h1 ^ (pdoom_u32($h1) >> 16), 2246822507)
        ^ pdoom_imul32($h2 ^ (pdoom_u32($h2) >> 13), 3266489909);
    $h2 = pdoom_imul32($h2 ^ (pdoom_u32($h2) >> 16), 2246822507)
        ^ pdoom_imul32($h1 ^ (pdoom_u32($h1) >> 13), 3266489909);
    $partA = str_pad(dechex(pdoom_u32($h2)), 8, '0', STR_PAD_LEFT);
    $partB = str_pad(dechex(pdoom_u32($h1)), 8, '0', STR_PAD_LEFT);
    return 'vt_' . $partA . $partB;
}

function pdoom_generate_voter_token(): string
{
    return 'pdoom_' . bin2hex(random_bytes(8));
}
