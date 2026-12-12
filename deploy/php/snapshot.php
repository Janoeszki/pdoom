<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/risk_engine.php';

function pdoom_effective_ref_iso(array $dbEvents): string
{
    $maxTs = max(time(), (int) strtotime('2026-12-12T09:00:00Z'));
    foreach ($dbEvents as $ev) {
        $t = strtotime((string) ($ev['occurred_at'] ?? ''));
        if ($t !== false && $t > $maxTs) {
            $maxTs = $t;
        }
    }
    return gmdate('Y-m-d\TH:i:s\Z', $maxTs);
}

function pdoom_build_driver_events(array $dbEvents, array $seedScoresMap): array
{
    $out = [];
    foreach ($dbEvents as $ev) {
        $slug = (string) $ev['slug'];
        $isLive = (int) ($ev['is_live'] ?? 0) === 1;
        if (isset($seedScoresMap[$slug])) {
            $seed = $seedScoresMap[$slug];
            if (($ev['status'] ?? '') !== 'manual_override' && !$isLive) {
                $out[] = [
                    'id' => $slug,
                    'slug' => $slug,
                    'published_at' => $ev['occurred_at'],
                    'fetched_at' => $ev['fetched_at'] ?? null,
                    'is_live' => $isLive,
                    'confidence' => (float) $ev['confidence'],
                    'max_source_weight' => (float) $ev['max_source_weight'],
                    'scores' => [
                        'gov' => (int) $ev['gov_score'],
                        'zoo' => (int) $ev['zoo_score'],
                        'mier' => (int) $ev['mier_score'],
                        'doom' => (int) $ev['doom_score'],
                    ],
                    'updatedFromSeed' => false,
                ];
            } else {
                $out[] = [
                    'id' => $slug,
                    'slug' => $slug,
                    'published_at' => $ev['occurred_at'],
                    'fetched_at' => $ev['fetched_at'] ?? null,
                    'is_live' => $isLive,
                    'confidence' => (float) $ev['confidence'],
                    'max_source_weight' => (float) $ev['max_source_weight'],
                    'scores' => [
                        'gov' => (int) $ev['gov_score'] - $seed['gov'],
                        'zoo' => (int) $ev['zoo_score'] - $seed['zoo'],
                        'mier' => (int) $ev['mier_score'] - $seed['mier'],
                        'doom' => (int) $ev['doom_score'] - $seed['doom'],
                    ],
                    'updatedFromSeed' => true,
                ];
            }
        } else {
            $out[] = [
                'id' => $slug,
                'slug' => $slug,
                'published_at' => $ev['occurred_at'],
                'fetched_at' => $ev['fetched_at'] ?? null,
                'is_live' => $isLive,
                'confidence' => (float) $ev['confidence'],
                'max_source_weight' => (float) $ev['max_source_weight'],
                'scores' => [
                    'gov' => (int) $ev['gov_score'],
                    'zoo' => (int) $ev['zoo_score'],
                    'mier' => (int) $ev['mier_score'],
                    'doom' => (int) $ev['doom_score'],
                ],
                'updatedFromSeed' => false,
            ];
        }
    }
    return $out;
}

function pdoom_build_delta_milestones(array $dbMilestones, array $seedMilestonesMap): array
{
    $seen = [];
    $deltaList = [];

    foreach ($dbMilestones as $m) {
        $slug = (string) $m['slug'];
        $seen[$slug] = true;
        $isActive = (int) ($m['is_active'] ?? 1) === 1;
        if (isset($seedMilestonesMap[$slug])) {
            $seed = $seedMilestonesMap[$slug];
            if ($isActive) {
                $dGov = (float) $m['d_gov'] - $seed['d_gov'];
                $dZoo = (float) $m['d_zoo'] - $seed['d_zoo'];
                $dMier = (float) $m['d_mier'] - $seed['d_mier'];
                $dDoom = (float) $m['d_doom'] - $seed['d_doom'];
                if ($dGov !== 0.0 || $dZoo !== 0.0 || $dMier !== 0.0 || $dDoom !== 0.0) {
                    $deltaList[] = [
                        'occurred_on' => $m['occurred_on'],
                        'is_active' => true,
                        'd_gov' => $dGov,
                        'd_zoo' => $dZoo,
                        'd_mier' => $dMier,
                        'd_doom' => $dDoom,
                    ];
                }
            } else {
                $deltaList[] = [
                    'occurred_on' => $seed['occurred_on'],
                    'is_active' => true,
                    'd_gov' => -$seed['d_gov'],
                    'd_zoo' => -$seed['d_zoo'],
                    'd_mier' => -$seed['d_mier'],
                    'd_doom' => -$seed['d_doom'],
                ];
            }
        } elseif ($isActive) {
            $deltaList[] = $m;
        }
    }

    foreach ($seedMilestonesMap as $slug => $seed) {
        if (!isset($seen[$slug])) {
            $deltaList[] = [
                'occurred_on' => $seed['occurred_on'],
                'is_active' => true,
                'd_gov' => -$seed['d_gov'],
                'd_zoo' => -$seed['d_zoo'],
                'd_mier' => -$seed['d_mier'],
                'd_doom' => -$seed['d_doom'],
            ];
        }
    }

    return $deltaList;
}

function pdoom_aggregate_votes_for_group(PDO $db, array $groupRow): array
{
    $seedVotes = pdoom_parse_json($groupRow['seed_votes_json'] ?? '{}', []);
    $seedThemes = pdoom_parse_json($groupRow['seed_themes_json'] ?? '{}', []);

    $isAlgemeen = ($groupRow['slug'] ?? '') === 'algemeen';
    $where = $isAlgemeen ? '' : 'WHERE vote_group_id = ?';
    $params = $isAlgemeen ? [] : [(int) $groupRow['id']];

    $st = $db->prepare("
        SELECT
          SUM(CASE WHEN vote = 'ja' THEN 1 ELSE 0 END) AS ja,
          SUM(CASE WHEN vote = 'nee' THEN 1 ELSE 0 END) AS nee,
          SUM(CASE WHEN vote = 'nee' AND survival_scenario = 'regie' THEN 1 ELSE 0 END) AS m_regie,
          SUM(CASE WHEN vote = 'nee' AND survival_scenario = 'zoo' THEN 1 ELSE 0 END) AS m_zoo,
          SUM(CASE WHEN vote = 'nee' AND survival_scenario = 'mier' THEN 1 ELSE 0 END) AS m_mier
        FROM public_votes
        {$where}
    ");
    $st->execute($params);
    $counts = $st->fetch() ?: [];

    $votes = [
        'ja' => (int) ($seedVotes['ja'] ?? 0) + (int) ($counts['ja'] ?? 0),
        'nee' => (int) ($seedVotes['nee'] ?? 0) + (int) ($counts['nee'] ?? 0),
        'm_regie' => (int) ($seedVotes['m_regie'] ?? 0) + (int) ($counts['m_regie'] ?? 0),
        'm_zoo' => (int) ($seedVotes['m_zoo'] ?? 0) + (int) ($counts['m_zoo'] ?? 0),
        'm_mier' => (int) ($seedVotes['m_mier'] ?? 0) + (int) ($counts['m_mier'] ?? 0),
    ];
    $votes['total'] = $votes['ja'] + $votes['nee'];
    $votes['ja_pct'] = $votes['total'] > 0 ? round(($votes['ja'] / $votes['total']) * 1000) / 10 : 0.0;
    $votes['nee_pct'] = $votes['total'] > 0 ? round(($votes['nee'] / $votes['total']) * 1000) / 10 : 0.0;

    $themeVotes = [];
    foreach ($seedThemes as $slug => $val) {
        $themeVotes[(string) $slug] = (int) $val;
    }

    $themeWhere = $where !== ''
        ? $where . ' AND pv.top_theme_id IS NOT NULL'
        : 'WHERE pv.top_theme_id IS NOT NULL';
    $tst = $db->prepare("
        SELECT t.slug AS theme_slug, COUNT(*) AS cnt
        FROM public_votes pv
        JOIN themes t ON t.id = pv.top_theme_id
        {$themeWhere}
        GROUP BY t.slug
    ");
    $tst->execute($params);
    foreach ($tst->fetchAll() as $row) {
        $s = (string) $row['theme_slug'];
        $themeVotes[$s] = ($themeVotes[$s] ?? 0) + (int) $row['cnt'];
    }

    return ['votes' => $votes, 'themeVotes' => $themeVotes];
}

function pdoom_compute_live_state(PDO $db, string $groupSlug = 'algemeen'): array
{
    $consts = pdoom_constants();
    $st = $db->prepare('SELECT * FROM vote_groups WHERE slug = ?');
    $st->execute([$groupSlug]);
    $groupRow = $st->fetch();

    if (!$groupRow && $groupSlug !== 'algemeen') {
        $st->execute(['algemeen']);
        $groupRow = $st->fetch();
    }
    if (!$groupRow) {
        $groupRow = [
            'id' => 0,
            'slug' => 'algemeen',
            'title' => 'Algemeen Publiek (p-doom.be)',
            'prior_n0_override' => null,
            'seed_votes_json' => '{}',
            'seed_themes_json' => '{}',
            'active_from' => null,
            'active_until' => null,
        ];
    }

    $dbEvents = $db->query("
        SELECT e.*, t.slug AS theme_slug, t.name AS theme_name, t.accent_hex
        FROM events e
        JOIN themes t ON t.id = e.primary_theme_id
        WHERE e.status != 'archived'
        ORDER BY e.occurred_at DESC
    ")->fetchAll();

    $dbMilestones = $db->query('SELECT * FROM milestones ORDER BY occurred_on ASC')->fetchAll();

    $driverEvents = pdoom_build_driver_events($dbEvents, $consts['seedEventScores']);
    $deltaMilestones = pdoom_build_delta_milestones($dbMilestones, $consts['seedMilestoneDeltas']);
    $refIso = pdoom_effective_ref_iso($dbEvents);
    $drivers = pdoom_compute_drivers_from_events(
        $driverEvents,
        $consts['baselineDrivers'],
        $refIso,
        $consts['seedEventIds'],
        $deltaMilestones
    );

    if ((int) $groupRow['id'] > 0) {
        $agg = pdoom_aggregate_votes_for_group($db, $groupRow);
        $votes = $agg['votes'];
        $themeVotes = $agg['themeVotes'];
    } else {
        $votes = ['ja' => 0, 'nee' => 0, 'm_regie' => 0, 'm_zoo' => 0, 'm_mier' => 0, 'total' => 0, 'ja_pct' => 0.0, 'nee_pct' => 0.0];
        $themeVotes = [];
    }

    $priorOverride = $groupRow['prior_n0_override'] !== null ? (float) $groupRow['prior_n0_override'] : null;
    $priorN0 = $priorOverride ?? (float) PDOOM_MODEL['priorN0'];
    $cox = pdoom_compute_cox($drivers);
    $bayes = pdoom_compute_bayes($cox, $votes, $priorN0);

    $themeRows = $db->query('SELECT * FROM themes ORDER BY sort_order ASC, id ASC')->fetchAll();
    $eventCountByTheme = [];
    foreach ($dbEvents as $ev) {
        $tid = (int) $ev['primary_theme_id'];
        $eventCountByTheme[$tid] = ($eventCountByTheme[$tid] ?? 0) + 1;
    }

    $themes = [];
    foreach ($themeRows as $t) {
        $tid = (int) $t['id'];
        $slug = (string) $t['slug'];
        $themes[] = [
            'id' => $tid,
            'slug' => $slug,
            'name' => $t['name'],
            'description_nl' => $t['description_nl'],
            'primary_drivers' => pdoom_parse_json($t['primary_drivers'] ?? '[]', []),
            'accent_hex' => $t['accent_hex'],
            'sort_order' => (int) $t['sort_order'],
            'event_count' => $eventCountByTheme[$tid] ?? 0,
            'vote_count' => $themeVotes[$slug] ?? 0,
        ];
    }

    $articlesCount = (int) $db->query('SELECT COUNT(*) FROM articles')->fetchColumn();
    $groupsCount = (int) $db->query('SELECT COUNT(*) FROM vote_groups')->fetchColumn();
    $activeMilestones = 0;
    foreach ($dbMilestones as $m) {
        if ((int) ($m['is_active'] ?? 0) === 1) {
            $activeMilestones++;
        }
    }

    return [
        'group' => [
            'id' => (int) $groupRow['id'],
            'slug' => $groupRow['slug'],
            'title' => $groupRow['title'],
            'prior_n0_override' => $priorOverride !== null ? (int) $priorOverride : null,
            'prior_n0' => (int) $priorN0,
            'active_from' => $groupRow['active_from'] ?? null,
            'active_until' => $groupRow['active_until'] ?? null,
            'vote_count' => $votes['total'],
        ],
        'drivers' => $drivers,
        'cox' => $cox,
        'bayes' => $bayes,
        'votes' => $votes,
        'counts' => [
            'events' => count($dbEvents),
            'articles' => $articlesCount,
            'milestones' => $activeMilestones,
            'groups' => $groupsCount,
        ],
        'themes' => $themes,
    ];
}

function pdoom_refresh_today_snapshot(PDO $db): array
{
    $state = pdoom_compute_live_state($db, 'algemeen');
    $snapshotDate = gmdate('Y-m-d');

    $sql = '
        INSERT INTO daily_snapshots (
          snapshot_date, z_gov, z_zoo, z_mier, z_doom,
          lambda_total, t50_years, t05_years, t95_years,
          p_regie, p_zoo, p_mier, p_doom, p5_zoo, p5_doom, governance_level,
          public_votes_count, public_votes_ja, public_votes_nee,
          post_p_regie, post_p_zoo, post_p_mier, post_p_doom, post_t50_years
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(snapshot_date) DO UPDATE SET
          z_gov = excluded.z_gov,
          z_zoo = excluded.z_zoo,
          z_mier = excluded.z_mier,
          z_doom = excluded.z_doom,
          lambda_total = excluded.lambda_total,
          t50_years = excluded.t50_years,
          t05_years = excluded.t05_years,
          t95_years = excluded.t95_years,
          p_regie = excluded.p_regie,
          p_zoo = excluded.p_zoo,
          p_mier = excluded.p_mier,
          p_doom = excluded.p_doom,
          p5_zoo = excluded.p5_zoo,
          p5_doom = excluded.p5_doom,
          governance_level = excluded.governance_level,
          public_votes_count = excluded.public_votes_count,
          public_votes_ja = excluded.public_votes_ja,
          public_votes_nee = excluded.public_votes_nee,
          post_p_regie = excluded.post_p_regie,
          post_p_zoo = excluded.post_p_zoo,
          post_p_mier = excluded.post_p_mier,
          post_p_doom = excluded.post_p_doom,
          post_t50_years = excluded.post_t50_years
    ';
    $st = $db->prepare($sql);
    $st->execute([
        $snapshotDate,
        $state['drivers']['gov'],
        $state['drivers']['zoo'],
        $state['drivers']['mier'],
        $state['drivers']['doom'],
        $state['cox']['lambdaTotal'],
        $state['cox']['t50'],
        $state['cox']['t05'],
        $state['cox']['t95'],
        $state['cox']['probs']['regie'],
        $state['cox']['probs']['zoo'],
        $state['cox']['probs']['mier'],
        $state['cox']['probs']['doom'],
        $state['cox']['p5Zoo'],
        $state['cox']['p5Doom'],
        $state['cox']['govLevel']['code'],
        $state['votes']['total'],
        $state['votes']['ja'],
        $state['votes']['nee'],
        $state['bayes']['probs']['regie'],
        $state['bayes']['probs']['zoo'],
        $state['bayes']['probs']['mier'],
        $state['bayes']['probs']['doom'],
        $state['bayes']['t50'],
    ]);

    $sel = $db->prepare('SELECT * FROM daily_snapshots WHERE snapshot_date = ?');
    $sel->execute([$snapshotDate]);
    return $sel->fetch() ?: [];
}

function pdoom_resolve_dominant_driver(array $scores): string
{
    $best = 'doom';
    $bestMag = -1;
    foreach (['doom', 'zoo', 'mier', 'gov'] as $k) {
        $mag = abs((float) ($scores[$k] ?? 0));
        if ($mag > $bestMag) {
            $bestMag = $mag;
            $best = $k;
        }
    }
    return $best;
}

function pdoom_build_motorkap_payload(PDO $db, string $group = 'algemeen', string $mode = 'news'): array
{
    $consts = pdoom_constants();
    $safeMode = $mode === 'bayes' ? 'bayes' : 'news';
    $state = pdoom_compute_live_state($db, $group);
    $activeResult = $safeMode === 'bayes' ? $state['bayes'] : $state['cox'];

    $dbEvents = $db->query("
        SELECT e.*, t.slug AS theme_slug, t.name AS theme_name, t.accent_hex AS theme_accent_hex
        FROM events e
        JOIN themes t ON t.id = e.primary_theme_id
        WHERE e.status != 'archived'
        ORDER BY e.occurred_at DESC
    ")->fetchAll();

    $assessmentsByEvent = [];
    foreach ($db->query('SELECT * FROM assessments ORDER BY event_id ASC, run_index ASC')->fetchAll() as $row) {
        $raw = pdoom_parse_json($row['raw_json'] ?? '{}', []);
        $eid = (int) $row['event_id'];
        $assessmentsByEvent[$eid][] = [
            'run_index' => (int) $row['run_index'],
            'model_id' => $row['model_id'],
            'prompt_version' => $row['prompt_version'],
            'event_title' => $raw['event_title'] ?? '',
            'theme' => $raw['theme'] ?? '',
            'scores' => [
                'gov' => (int) $row['gov_score'],
                'zoo' => (int) $row['zoo_score'],
                'mier' => (int) $row['mier_score'],
                'doom' => (int) $row['doom_score'],
            ],
            'rationale' => $raw['rationale'] ?? ($raw['rationale_nl'] ?? ''),
            'cost_usd' => (float) $row['cost_usd'],
            'created_at' => $row['created_at'],
        ];
    }

    $articlesByEvent = [];
    foreach ($db->query('SELECT id, event_id, canonical_url, title, publisher, source_category, summary, published_at FROM articles WHERE event_id IS NOT NULL ORDER BY published_at DESC')->fetchAll() as $art) {
        $eid = (int) $art['event_id'];
        $articlesByEvent[$eid][] = $art;
    }

    $eventsByThemeId = [];
    foreach ($dbEvents as $ev) {
        $eventsByThemeId[(int) $ev['primary_theme_id']][] = $ev;
    }

    $totalThemeVotes = 0;
    foreach ($state['themes'] as $t) {
        $totalThemeVotes += (int) ($t['vote_count'] ?? 0);
    }
    if ($totalThemeVotes <= 0) {
        $totalThemeVotes = 1;
    }

    $hills = [];
    foreach ($state['themes'] as $idx => $t) {
        $slug = (string) $t['slug'];
        $coords = $consts['hillCoords'][$slug] ?? [
            'x' => cos(($idx / 9.0) * M_PI * 2.0) * 32.0,
            'z' => sin(($idx / 9.0) * M_PI * 2.0) * 32.0,
        ];
        $themeEvents = $eventsByThemeId[(int) $t['id']] ?? [];
        $primaryDriver = $t['primary_drivers'][0] ?? 'doom';

        $eventImpact = 0.0;
        foreach ($themeEvents as $ev) {
            $mag = abs((int) $ev['gov_score']) + abs((int) $ev['zoo_score']) + abs((int) $ev['mier_score']) + abs((int) $ev['doom_score']);
            $eventImpact += $mag * (float) ($ev['max_source_weight'] ?? 0.5) * (float) ($ev['confidence'] ?? 1.0);
        }

        $driverBoost = abs((float) ($state['drivers'][$primaryDriver] ?? 0.0)) * 4.5;
        $voteShare = ((int) ($t['vote_count'] ?? 0)) / $totalThemeVotes;
        $bayesShift = $safeMode === 'bayes'
            ? ($voteShare * 18.0) + (($state['bayes']['probs']['doom'] - $state['cox']['probs']['doom']) * 16.0)
            : 0.0;

        $rawHeight = 5.5 + $eventImpact * 1.35 + $driverBoost + $bayesShift;
        $height = round(max(4.5, min(20.0, $rawHeight)) * 100.0) / 100.0;
        $impact = round(($eventImpact + ($safeMode === 'bayes' ? $voteShare * 10.0 : 0.0)) * 100.0) / 100.0;

        $hills[] = [
            'id' => (int) $t['id'],
            'slug' => $slug,
            'name' => $t['name'],
            'description_nl' => $t['description_nl'] ?? '',
            'accentHex' => $t['accent_hex'],
            'x' => $coords['x'],
            'z' => $coords['z'],
            'height' => $height,
            'impact' => $impact,
            'dominantDriver' => $primaryDriver,
            'eventCount' => count($themeEvents),
            'voteCount' => (int) ($t['vote_count'] ?? 0),
        ];
    }

    $beacons = [];
    $hillCounters = [];
    foreach ($dbEvents as $ev) {
        $tid = (int) $ev['primary_theme_id'];
        $idxInHill = $hillCounters[$tid] ?? 0;
        $hillCounters[$tid] = $idxInHill + 1;

        $radius = 5.6 + $idxInHill * 2.3;
        $angle = $idxInHill * 2.39996 + ($tid * 0.7);
        $offsetX = round(cos($angle) * $radius * 100.0) / 100.0;
        $offsetZ = round(sin($angle) * $radius * 100.0) / 100.0;

        $scores = [
            'gov' => (int) $ev['gov_score'],
            'zoo' => (int) $ev['zoo_score'],
            'mier' => (int) $ev['mier_score'],
            'doom' => (int) $ev['doom_score'],
        ];
        $dominantDriver = pdoom_resolve_dominant_driver($scores);
        $colorHex = $consts['driverColorHex'][$dominantDriver] ?? '#FF3521';
        $eid = (int) $ev['id'];

        $beacons[] = [
            'id' => $eid,
            'slug' => $ev['slug'],
            'title_nl' => $ev['title_nl'],
            'summary_nl' => $ev['summary_nl'],
            'rationale_nl' => $ev['rationale_nl'],
            'occurred_at' => $ev['occurred_at'],
            'is_live' => ((int) ($ev['is_live'] ?? 0)) === 1,
            'themeSlug' => $ev['theme_slug'],
            'themeName' => $ev['theme_name'],
            'hillId' => $tid,
            'offsetX' => $offsetX,
            'offsetZ' => $offsetZ,
            'scores' => $scores,
            'confidence' => (float) $ev['confidence'],
            'max_source_weight' => (float) $ev['max_source_weight'],
            'source_tier' => $ev['source_tier'],
            'status' => $ev['status'],
            'override_note' => $ev['override_note'] ?? null,
            'dominantDriver' => $dominantDriver,
            'colorHex' => $colorHex,
            'runs' => $assessmentsByEvent[$eid] ?? [],
            'articles' => $articlesByEvent[$eid] ?? [],
        ];
    }

    return [
        'mode' => $safeMode,
        'group' => $state['group'],
        'drivers' => $state['drivers'],
        'cox' => $state['cox'],
        'bayes' => $state['bayes'],
        'activeResult' => $activeResult,
        'stats' => [
            'eventsCount' => $state['counts']['events'],
            'articlesCount' => $state['counts']['articles'],
            'milestonesCount' => $state['counts']['milestones'],
        ],
        'hills' => $hills,
        'beacons' => $beacons,
    ];
}
