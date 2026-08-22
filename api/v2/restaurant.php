<?php
/**
 * /api/v2/restaurant.php — Restaurant mode
 *
 * POST action=scan     { images: [base64, ...], venue_name? }
 *      Reads a photographed wine list, matches each line against the catalog,
 *      and returns every wine with a short description and price context.
 *
 * POST action=pair     { scan_id | items, dish }
 *      Ranks the wines on that list against what you're about to eat.
 *
 * GET  action=history                 -> recent scans (for offline recall)
 * GET  action=scan_detail&scan_id=    -> one stored scan
 *
 * Cost control: a repeat scan of the same photo returns the stored result and
 * never calls Vision again. Descriptions come from wines_ai where they already
 * exist; only genuinely unknown wines get generated text, in a single batched call.
 */

declare(strict_types=1);
@set_time_limit(120);

require_once __DIR__ . '/../../db.php';            // $pdo, $winelist_pdo
require_once __DIR__ . '/../api_auth_middleware.php';

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Authorization, Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }

$userId = get_authenticated_user_id();

const VISION_MODEL = 'gpt-4o';        // list photos need the stronger vision model
const TEXT_MODEL   = 'gpt-4o-mini';
const MAX_IMAGES   = 4;
const MAX_ITEMS    = 60;

function body_input(): array {
    static $c = null;
    if ($c !== null) return $c;
    $raw  = file_get_contents('php://input') ?: '';
    $json = json_decode($raw, true);
    $c = array_merge($_GET, $_POST, is_array($json) ? $json : []);
    return $c;
}

function fail(string $msg, int $code = 400): void {
    http_response_code($code);
    echo json_encode(['ok' => false, 'error' => $msg]);
    exit;
}

function openai_key(): string {
    $k = $_ENV['OPENAI_API_KEY'] ?? getenv('OPENAI_API_KEY') ?: '';
    if (!$k) fail('server missing OPENAI_API_KEY', 500);
    return (string)$k;
}

/** POST to chat/completions with JSON-object response format. Returns decoded array. */
function openai_json(array $messages, string $model, int $maxTokens = 3000, float $temp = 0.2): array {
    $ch = curl_init('https://api.openai.com/v1/chat/completions');
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 90,
        CURLOPT_HTTPHEADER     => [
            'Authorization: Bearer ' . openai_key(),
            'Content-Type: application/json',
        ],
        CURLOPT_POSTFIELDS     => json_encode([
            'model'           => $model,
            'temperature'     => $temp,
            'max_tokens'      => $maxTokens,
            'response_format' => ['type' => 'json_object'],
            'messages'        => $messages,
        ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
    ]);
    $raw  = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err  = curl_error($ch);
    curl_close($ch);

    if ($raw === false || $code >= 400) {
        error_log("[restaurant] openai HTTP {$code} {$err} " . substr((string)$raw, 0, 400));
        return [];
    }
    $json = json_decode((string)$raw, true);
    $txt  = $json['choices'][0]['message']['content'] ?? '{}';
    $out  = json_decode($txt, true);
    return is_array($out) ? $out : [];
}

/** Strip a data: prefix and whitespace from a base64 payload. */
function clean_b64(string $s): string {
    $s = trim($s);
    if (str_starts_with($s, 'data:')) {
        $comma = strpos($s, ',');
        if ($comma !== false) $s = substr($s, $comma + 1);
    }
    return preg_replace('/\s+/', '', $s) ?? '';
}

// ===========================================================================
// Catalog matching
// ===========================================================================

/**
 * Turn a menu line into a boolean FULLTEXT query.
 * Menu lines are noisy ("Dom. Roulot, Meursault 'Les Tessons' 2019"), so we
 * require nothing and rank by score instead — a hard AND would miss almost
 * every line.
 */
function ft_query(string $text): string {
    $text = preg_replace('/[+\-~*@()"><\']/u', ' ', $text) ?? '';
    $tokens = [];
    foreach (preg_split('/\s+/u', $text) as $t) {
        $t = trim($t);
        if ($t === '' || mb_strlen($t) < 3) continue;
        if (preg_match('/^\d+$/', $t)) continue;             // vintages handled separately
        $tokens[] = $t . '*';
        if (count($tokens) >= 8) break;
    }
    return implode(' ', $tokens);
}

/**
 * Find the best catalog rows for one parsed menu item.
 * Returns [best, alternates[]] — best is null when nothing scores well enough.
 */
function match_catalog(PDO $cat, array $item): array {
    $needle = trim(($item['producer'] ?? '') . ' ' . ($item['name'] ?? '') . ' ' . ($item['region'] ?? ''));
    if ($needle === '') return [null, []];

    $rows = [];
    $bool = ft_query($needle);

    if ($bool !== '') {
        try {
            $sql = "SELECT id, name, winery, vintage, region, country, grapes, type, style,
                           rating, price, image_url, food_pairings,
                           MATCH(name, winery, grapes, region, country)
                             AGAINST (:bq IN BOOLEAN MODE) AS score
                    FROM wines
                    WHERE MATCH(name, winery, grapes, region, country)
                          AGAINST (:bq IN BOOLEAN MODE)
                    ORDER BY score DESC
                    LIMIT 25";
            $st = $cat->prepare($sql);
            $st->execute([':bq' => $bool]);
            $rows = $st->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            $rows = [];
        }
    }

    // LIKE fallback on producer, which is the most reliably printed part of a list.
    if (!$rows && !empty($item['producer'])) {
        $st = $cat->prepare("SELECT id, name, winery, vintage, region, country, grapes, type, style,
                                    rating, price, image_url, food_pairings, 0 AS score
                             FROM wines WHERE winery LIKE ? LIMIT 25");
        $st->execute(['%' . $item['producer'] . '%']);
        $rows = $st->fetchAll(PDO::FETCH_ASSOC);
    }

    if (!$rows) return [null, []];

    // Re-rank: exact vintage is worth a lot, producer overlap is worth more than
    // a generic name match, and a wildly different region is a red flag.
    $wantVintage = (int)($item['vintage'] ?? 0);
    $wantProd    = mb_strtolower((string)($item['producer'] ?? ''));
    $wantRegion  = mb_strtolower((string)($item['region'] ?? ''));

    foreach ($rows as &$r) {
        $s = (float)$r['score'];
        $rowProd = mb_strtolower((string)$r['winery']);

        if ($wantProd !== '' && $rowProd !== '') {
            similar_text($wantProd, $rowProd, $pct);
            $s += ($pct / 100) * 6.0;
        }
        if ($wantVintage > 0 && (int)$r['vintage'] === $wantVintage) $s += 4.0;
        elseif ($wantVintage > 0 && (int)$r['vintage'] > 0)          $s -= 0.5;

        if ($wantRegion !== '' && $r['region']) {
            if (str_contains(mb_strtolower((string)$r['region']), $wantRegion)
                || str_contains($wantRegion, mb_strtolower((string)$r['region']))) {
                $s += 2.0;
            }
        }
        $r['_score'] = $s;
    }
    unset($r);

    usort($rows, fn($a, $b) => $b['_score'] <=> $a['_score']);

    // Below this the "match" is usually a coincidental word collision, and a
    // wrong confident answer is worse than an honest blank.
    $best = ($rows[0]['_score'] ?? 0) >= 3.0 ? $rows[0] : null;

    return [$best, array_slice($rows, 1, 2)];
}

/** First two sentences of the AI tasting note, for a compact card blurb. */
function short_note(?string $md): ?string {
    if (!$md) return null;
    $txt = trim(preg_replace('/[#*_`>\-]+/', ' ', $md) ?? '');
    $txt = preg_replace('/\s+/u', ' ', $txt) ?? '';
    if ($txt === '') return null;
    $parts = preg_split('/(?<=[.!?])\s+/u', $txt) ?: [];
    return mb_substr(trim(implode(' ', array_slice($parts, 0, 2))), 0, 260);
}

// ===========================================================================
// Actions
// ===========================================================================

$in     = body_input();
$action = (string)($in['action'] ?? '');

try {

// ---------------------------------------------------------------------------
    if ($action === 'history') {
        $st = $pdo->prepare("SELECT id, venue_name, item_count, created_at
                         FROM restaurant_scans
                         WHERE user_id = ? ORDER BY created_at DESC LIMIT 25");
        $st->execute([$userId]);
        echo json_encode(['ok' => true, 'scans' => $st->fetchAll(PDO::FETCH_ASSOC)]);
        exit;
    }

// ---------------------------------------------------------------------------
    if ($action === 'scan_detail') {
        $id = (int)($in['scan_id'] ?? 0);
        $st = $pdo->prepare("SELECT id, venue_name, items_json, created_at
                         FROM restaurant_scans WHERE id = ? AND user_id = ? LIMIT 1");
        $st->execute([$id, $userId]);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        if (!$row) fail('not found', 404);
        echo json_encode([
            'ok'         => true,
            'scan_id'    => (int)$row['id'],
            'venue_name' => $row['venue_name'],
            'created_at' => $row['created_at'],
            'items'      => json_decode($row['items_json'], true) ?: [],
        ]);
        exit;
    }

// ---------------------------------------------------------------------------
// SCAN
// ---------------------------------------------------------------------------
    if ($action === 'scan') {
        $images = $in['images'] ?? ($in['image_base64'] ?? null);
        if (is_string($images)) $images = [$images];
        if (!is_array($images) || !$images) fail('images required');

        $images = array_slice(array_map('clean_b64', $images), 0, MAX_IMAGES);
        foreach ($images as $b64) {
            if ($b64 === '' || strlen($b64) < 100) fail('invalid image data');
        }

        $venue = mb_substr(trim((string)($in['venue_name'] ?? '')), 0, 160) ?: null;
        $hash  = hash('sha256', implode('|', $images));

        // Same photo, same user, recently — hand back the stored parse.
        $prev = $pdo->prepare("SELECT id, items_json, venue_name FROM restaurant_scans
                           WHERE user_id = ? AND image_hash = ?
                             AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
                           ORDER BY id DESC LIMIT 1");
        $prev->execute([$userId, $hash]);
        if ($row = $prev->fetch(PDO::FETCH_ASSOC)) {
            echo json_encode([
                'ok'       => true,
                'cached'   => true,
                'scan_id'  => (int)$row['id'],
                'venue_name' => $row['venue_name'],
                'items'    => json_decode($row['items_json'], true) ?: [],
            ]);
            exit;
        }

        // ---- 1. Vision: read the list -----------------------------------------
        $sys = <<<SYS
You transcribe restaurant wine lists from photographs. Return JSON only.

Schema:
{
  "venue_name": string|null,
  "items": [
    {
      "producer": string|null,     // domaine, chateau, or winery
      "name": string|null,         // cuvee, vineyard, or appellation as printed
      "vintage": number|null,      // 4-digit year, null for NV or unstated
      "region": string|null,
      "grapes": string|null,       // only if printed
      "type": "Red"|"White"|"Rose"|"Sparkling"|"Dessert"|"Fortified"|null,
      "glass_price": number|null,  // numeric only, no currency symbol
      "bottle_price": number|null,
      "section": string|null       // the heading it sat under, e.g. "By the Glass", "Burgundy"
    }
  ]
}

Rules:
- Transcribe exactly what is printed. Do not correct spellings or add wines.
- If a line is unreadable, skip it rather than guessing.
- A price with no bottle/glass label on a by-the-glass section is glass_price.
- Split producer from cuvee when the printed form makes it clear; otherwise put
  the whole string in "name" and leave "producer" null.
- Return at most 60 items, in the order they appear.
SYS;

        $content = [['type' => 'text', 'text' => 'Transcribe this wine list.']];
        foreach ($images as $b64) {
            $content[] = [
                'type'      => 'image_url',
                'image_url' => ['url' => 'data:image/jpeg;base64,' . $b64, 'detail' => 'high'],
            ];
        }

        $parsed = openai_json([
            ['role' => 'system', 'content' => $sys],
            ['role' => 'user',   'content' => $content],
        ], VISION_MODEL, 4000, 0.1);

        $items = array_slice(is_array($parsed['items'] ?? null) ? $parsed['items'] : [], 0, MAX_ITEMS);
        if (!$items) fail('could not read a wine list in that photo', 422);

        $venue = $venue ?: (is_string($parsed['venue_name'] ?? null) ? mb_substr($parsed['venue_name'], 0, 160) : null);

        // ---- 2. Match against the catalog -------------------------------------
        $out       = [];
        $needBlurb = [];   // index => item, for wines we have no note for

        foreach ($items as $idx => $item) {
            $item = [
                'producer'     => $item['producer'] ?? null,
                'name'         => $item['name'] ?? null,
                'vintage'      => isset($item['vintage']) ? (int)$item['vintage'] : null,
                'region'       => $item['region'] ?? null,
                'grapes'       => $item['grapes'] ?? null,
                'type'         => $item['type'] ?? null,
                'glass_price'  => isset($item['glass_price'])  ? (float)$item['glass_price']  : null,
                'bottle_price' => isset($item['bottle_price']) ? (float)$item['bottle_price'] : null,
                'section'      => $item['section'] ?? null,
            ];

            $haveCatalog = isset($winelist_pdo) && $winelist_pdo instanceof PDO;
            [$best, $alts] = $haveCatalog ? match_catalog($winelist_pdo, $item) : [null, []];

            $entry = [
                'index'        => $idx,
                'as_printed'   => trim(implode(' ', array_filter([
                    $item['producer'], $item['name'],
                    $item['vintage'] ?: null,
                ]))),
                'producer'     => $item['producer'],
                'name'         => $item['name'],
                'vintage'      => $item['vintage'],
                'region'       => $item['region'],
                'type'         => $item['type'],
                'section'      => $item['section'],
                'glass_price'  => $item['glass_price'],
                'bottle_price' => $item['bottle_price'],
                'match'        => null,
                'alternates'   => [],
                'blurb'        => null,
                'in_your_cellar' => false,
                'you_have_tried' => false,
            ];

            if ($best) {
                $wineId = (int)$best['id'];

                // Tasting note from the catalog if we already generated one.
                $note = null;
                try {
                    $ns = $winelist_pdo->prepare("SELECT notes_md FROM wines_ai WHERE wine_id = ? LIMIT 1");
                    $ns->execute([$wineId]);
                    $note = short_note($ns->fetchColumn() ?: null);
                } catch (Throwable $e) { /* wines_ai may lag behind wines */ }

                // Region data in the catalog is unreliable; fall back to country.
                $region = trim((string)($best['region'] ?? ''));
                if ($region === '' || mb_strlen($region) > 60) $region = (string)($best['country'] ?? '');

                $entry['match'] = [
                    'wine_id'   => $wineId,
                    'name'      => $best['name'],
                    'winery'    => $best['winery'],
                    'vintage'   => $best['vintage'] ? (int)$best['vintage'] : null,
                    'region'    => $region ?: null,
                    'grapes'    => $best['grapes'],
                    'type'      => $best['type'],
                    'rating'    => $best['rating'] !== null ? (float)$best['rating'] : null,
                    'retail'    => $best['price'] !== null ? (float)$best['price'] : null,
                    'image_url' => $best['image_url'],
                    'pairings'  => $best['food_pairings'],
                    'confidence'=> round(min(1.0, (float)$best['_score'] / 12), 2),
                ];
                $entry['alternates'] = array_map(fn($a) => [
                    'wine_id' => (int)$a['id'],
                    'name'    => $a['name'],
                    'winery'  => $a['winery'],
                    'vintage' => $a['vintage'] ? (int)$a['vintage'] : null,
                ], $alts);

                // Markup on the list vs. catalog retail — the number people actually
                // want at the table.
                if ($entry['bottle_price'] && $entry['match']['retail']) {
                    $entry['markup_x'] = round($entry['bottle_price'] / max(0.01, $entry['match']['retail']), 1);
                }

                $entry['blurb'] = $note;
                if (!$note) $needBlurb[$idx] = $entry;

                // Have they owned or drunk this before?
                $own = $pdo->prepare("SELECT COALESCE(past,0) AS past FROM bottles
                                  WHERE user_id = ? AND wine_id = ? LIMIT 5");
                $own->execute([$userId, $wineId]);
                foreach ($own->fetchAll(PDO::FETCH_ASSOC) as $b) {
                    if ((int)$b['past'] === 1) $entry['you_have_tried'] = true;
                    else $entry['in_your_cellar'] = true;
                }
            } else {
                $needBlurb[$idx] = $entry;
            }

            $out[$idx] = $entry;
        }

        // ---- 3. One batched call for the missing descriptions ------------------
        if ($needBlurb) {
            $lines = [];
            foreach ($needBlurb as $i => $e) {
                $lines[] = [
                    'i'        => $i,
                    'producer' => $e['producer'],
                    'name'     => $e['name'],
                    'vintage'  => $e['vintage'],
                    'region'   => $e['region'],
                    'type'     => $e['type'],
                ];
            }

            $blurbSys = 'You are a sommelier writing one-line notes for a restaurant wine list. '
                . 'For each entry return a single sentence, max 22 words, describing how the wine '
                . 'tastes and what it suits. Be concrete about structure and flavour. No marketing '
                . 'language, no scores, no prices. If an entry is too vague to describe honestly, '
                . 'return null for it. Return JSON: {"notes":[{"i":number,"note":string|null}]}';

            $res = openai_json([
                ['role' => 'system', 'content' => $blurbSys],
                ['role' => 'user',   'content' => json_encode($lines, JSON_UNESCAPED_SLASHES)],
            ], TEXT_MODEL, 2000, 0.4);

            foreach (($res['notes'] ?? []) as $n) {
                $i = (int)($n['i'] ?? -1);
                if (isset($out[$i]) && !empty($n['note'])) {
                    $out[$i]['blurb'] = mb_substr((string)$n['note'], 0, 260);
                }
            }
        }

        $items = array_values($out);

        // ---- 4. Store ----------------------------------------------------------
        $ins = $pdo->prepare("INSERT INTO restaurant_scans
                            (user_id, venue_name, image_hash, items_json, item_count, created_at)
                          VALUES (?,?,?,?,?,NOW())");
        $ins->execute([
            $userId, $venue, $hash,
            json_encode($items, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
            count($items),
        ]);

        echo json_encode([
            'ok'         => true,
            'cached'     => false,
            'scan_id'    => (int)$pdo->lastInsertId(),
            'venue_name' => $venue,
            'items'      => $items,
        ]);
        exit;
    }

// ---------------------------------------------------------------------------
// PAIR
// ---------------------------------------------------------------------------
    if ($action === 'pair') {
        $dish = trim((string)($in['dish'] ?? ''));
        if ($dish === '') fail('dish required');
        $dish = mb_substr($dish, 0, 500);

        $scanId = (int)($in['scan_id'] ?? 0);
        $items  = is_array($in['items'] ?? null) ? $in['items'] : [];

        if (!$items && $scanId > 0) {
            $st = $pdo->prepare("SELECT items_json FROM restaurant_scans
                             WHERE id = ? AND user_id = ? LIMIT 1");
            $st->execute([$scanId, $userId]);
            $items = json_decode((string)$st->fetchColumn(), true) ?: [];
        }
        if (!$items) fail('no wine list to pair against');

        // Send the model a compact view — everything it needs to judge, nothing else.
        $candidates = [];
        foreach (array_slice($items, 0, MAX_ITEMS) as $i => $it) {
            $m = $it['match'] ?? null;
            $candidates[] = array_filter([
                'i'        => $i,
                'wine'     => $it['as_printed'] ?? trim(($it['producer'] ?? '') . ' ' . ($it['name'] ?? '')),
                'vintage'  => $it['vintage'] ?? null,
                'region'   => $m['region'] ?? ($it['region'] ?? null),
                'grapes'   => $m['grapes'] ?? null,
                'type'     => $m['type'] ?? ($it['type'] ?? null),
                'note'     => $it['blurb'] ?? null,
                'glass'    => $it['glass_price'] ?? null,
                'bottle'   => $it['bottle_price'] ?? null,
            ], fn($v) => $v !== null && $v !== '');
        }

        $pairSys = <<<SYS
You are a sommelier at the table. The guest tells you what they are eating and
gives you the restaurant's list. Pick from that list only — never suggest a wine
that is not on it.

Return JSON:
{
  "picks": [
    { "i": number,          // the candidate index you are choosing
      "rank": 1|2|3,
      "reason": string,     // <= 30 words, specific to this dish and this wine
      "confidence": "high"|"medium"|"low" }
  ],
  "value_pick": { "i": number, "reason": string } | null,
  "note": string|null       // <= 25 words: one caveat, or how the table should order
}

Rules:
- Rank 1 is the best match for the food, whatever it costs.
- value_pick is the best drinking per dollar on the list for this dish, and may
  repeat rank 1 only if nothing cheaper comes close.
- Reason must name the mechanism: acidity against fat, tannin against protein,
  a regional pairing, matching weight. Never say "pairs beautifully".
- If the dish is vague or the list has nothing suitable, say so in "note" and
  return fewer picks. Do not invent a match.
SYS;

        $res = openai_json([
            ['role' => 'system', 'content' => $pairSys],
            ['role' => 'user', 'content' => json_encode([
                'dish' => $dish,
                'list' => $candidates,
            ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)],
        ], TEXT_MODEL, 1200, 0.3);

        // Resolve indices back to the full item objects so the app doesn't have to.
        $picks = [];
        foreach (($res['picks'] ?? []) as $p) {
            $i = (int)($p['i'] ?? -1);
            if (!isset($items[$i])) continue;
            $picks[] = [
                'rank'       => (int)($p['rank'] ?? count($picks) + 1),
                'reason'     => (string)($p['reason'] ?? ''),
                'confidence' => in_array($p['confidence'] ?? '', ['high','medium','low'], true)
                    ? $p['confidence'] : 'medium',
                'item'       => $items[$i],
            ];
        }
        usort($picks, fn($a, $b) => $a['rank'] <=> $b['rank']);

        $valuePick = null;
        $vi = (int)($res['value_pick']['i'] ?? -1);
        if (isset($items[$vi])) {
            $valuePick = [
                'reason' => (string)($res['value_pick']['reason'] ?? ''),
                'item'   => $items[$vi],
            ];
        }

        if ($scanId > 0) {
            $pdo->prepare("INSERT INTO restaurant_pairings (scan_id, user_id, dish, result_json, created_at)
                       VALUES (?,?,?,?,NOW())")
                ->execute([$scanId, $userId, $dish,
                    json_encode(['picks' => $picks, 'value_pick' => $valuePick],
                        JSON_UNESCAPED_SLASHES)]);
        }

        echo json_encode([
            'ok'         => true,
            'dish'       => $dish,
            'picks'      => $picks,
            'value_pick' => $valuePick,
            'note'       => $res['note'] ?? null,
        ]);
        exit;
    }

    fail('unknown action');

} catch (Throwable $e) {
    error_log('[api/v2/restaurant] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'server_error']);
}