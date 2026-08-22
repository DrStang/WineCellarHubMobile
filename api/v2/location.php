<?php
/**
 * /api/v2/location.php — structured cellar locations
 *
 * GET   action=map                     -> zones -> racks -> counts (the cellar overview)
 * GET   action=list&zone=&rack=&shelf= -> bottles at a location, in physical order
 * GET   action=suggest                 -> distinct zones/racks/shelves for autocomplete
 * GET   action=find&q=                 -> "where is my Barolo" lookup
 * POST  action=set   { bottle_id, zone, rack, shelf, bin }
 * POST  action=move  { from:{zone,rack,shelf}, to:{zone,rack,shelf} }  -> bulk move
 *
 * Writes both the structured loc_* columns AND the free-text `location` column,
 * so the existing web pages (add_bottle.php, edit_bottle.php, bottle.php) keep
 * showing the right thing without any change.
 */

declare(strict_types=1);

require_once __DIR__ . '/../../db.php';
require_once __DIR__ . '/../api_auth_middleware.php';

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Authorization, Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }

$userId = get_authenticated_user_id();

function body_input(): array {
    static $cache = null;
    if ($cache !== null) return $cache;
    $raw  = file_get_contents('php://input') ?: '';
    $json = json_decode($raw, true);
    $cache = array_merge($_GET, $_POST, is_array($json) ? $json : []);
    return $cache;
}

function fail(string $msg, int $code = 400): void {
    http_response_code($code);
    echo json_encode(['ok' => false, 'error' => $msg]);
    exit;
}

/** Trim, cap length, and collapse empties to null. */
function loc_part($v, int $max = 24): ?string {
    $v = trim((string)$v);
    if ($v === '') return null;
    $v = preg_replace('/\s+/u', ' ', $v);
    return mb_substr($v, 0, $max);
}

/**
 * Sort key that makes A2 come before A10 and Shelf 3 before Shelf 12.
 * Left-pad the alpha part with spaces, zero-pad the numeric parts.
 */
function loc_sort_key(?string $rack, ?string $shelf, ?string $bin): ?string {
    if ($rack === null && $shelf === null && $bin === null) return null;
    return str_pad((string)$rack, 8, ' ', STR_PAD_LEFT)
        . str_pad((string)$shelf, 6, '0', STR_PAD_LEFT)
        . str_pad((string)$bin, 6, '0', STR_PAD_LEFT);
}

/** Human label written back into bottles.location for the web app. */
function loc_display(?string $zone, ?string $rack, ?string $shelf, ?string $bin): string {
    $parts = [];
    if ($rack !== null)  $parts[] = 'Rack ' . $rack;
    if ($shelf !== null) $parts[] = 'Shelf ' . $shelf;
    if ($bin !== null)   $parts[] = 'Bin ' . $bin;
    if (!$parts) return (string)$zone;
    $tail = implode(' · ', $parts);
    return $zone !== null ? "{$zone} · {$tail}" : $tail;
}

$in     = body_input();
$action = (string)($in['action'] ?? 'map');

try {
    // -----------------------------------------------------------------------
    // MAP — the cellar overview: zones, their racks, and how full each one is.
    // -----------------------------------------------------------------------
    if ($action === 'map') {
        $sql = "SELECT COALESCE(loc_zone, '') AS zone,
                       COALESCE(loc_rack, '') AS rack,
                       COUNT(*)                       AS bottle_count,
                       SUM(COALESCE(quantity, 1))     AS total_quantity,
                       SUM(CASE WHEN COALESCE(drink_to, '9999-12-31') < CURDATE()
                                THEN 1 ELSE 0 END)    AS past_peak_count
                FROM bottles
                WHERE user_id = ? AND COALESCE(past, 0) = 0
                GROUP BY zone, rack
                ORDER BY zone, rack";
        $st = $pdo->prepare($sql);
        $st->execute([$userId]);

        $zones = [];
        $unassigned = 0;
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $zone = $row['zone'];
            if ($zone === '') { $unassigned += (int)$row['bottle_count']; continue; }
            if (!isset($zones[$zone])) {
                $zones[$zone] = ['zone' => $zone, 'bottle_count' => 0, 'racks' => []];
            }
            $zones[$zone]['bottle_count'] += (int)$row['bottle_count'];
            if ($row['rack'] !== '') {
                $zones[$zone]['racks'][] = [
                    'rack'            => $row['rack'],
                    'bottle_count'    => (int)$row['bottle_count'],
                    'total_quantity'  => (int)$row['total_quantity'],
                    'past_peak_count' => (int)$row['past_peak_count'],
                ];
            }
        }

        echo json_encode([
            'ok'         => true,
            'zones'      => array_values($zones),
            'unassigned' => $unassigned,
        ]);
        exit;
    }

    // -----------------------------------------------------------------------
    // LIST — what's physically at this spot, in the order you'd walk the rack.
    // -----------------------------------------------------------------------
    if ($action === 'list') {
        $where = ['user_id = ?', 'COALESCE(past, 0) = 0'];
        $args  = [$userId];

        if (isset($in['zone'])) {
            if (loc_part($in['zone'], 48) === null) { $where[] = 'loc_zone IS NULL'; }
            else { $where[] = 'loc_zone = ?'; $args[] = loc_part($in['zone'], 48); }
        }
        if (!empty($in['rack']))  { $where[] = 'loc_rack = ?';  $args[] = loc_part($in['rack']); }
        if (!empty($in['shelf'])) { $where[] = 'loc_shelf = ?'; $args[] = loc_part($in['shelf']); }

        $sql = "SELECT id, wine_id, name, winery, vintage, type, region, country,
                       quantity, photo_path, my_rating, drink_from, drink_to,
                       loc_zone, loc_rack, loc_shelf, loc_bin, location
                FROM bottles
                WHERE " . implode(' AND ', $where) . "
                ORDER BY loc_sort_key IS NULL, loc_sort_key, winery, name
                LIMIT 500";
        $st = $pdo->prepare($sql);
        $st->execute($args);

        echo json_encode(['ok' => true, 'bottles' => $st->fetchAll(PDO::FETCH_ASSOC)]);
        exit;
    }

    // -----------------------------------------------------------------------
    // SUGGEST — autocomplete values, so people reuse names instead of inventing
    // "Cellar", "cellar", and "The Cellar" as three separate zones.
    // -----------------------------------------------------------------------
    if ($action === 'suggest') {
        $out = [];
        foreach (['zone' => 'loc_zone', 'rack' => 'loc_rack', 'shelf' => 'loc_shelf'] as $key => $col) {
            $st = $pdo->prepare("SELECT DISTINCT {$col} AS v FROM bottles
                                 WHERE user_id = ? AND {$col} IS NOT NULL AND {$col} <> ''
                                 ORDER BY {$col} LIMIT 60");
            $st->execute([$userId]);
            $out[$key] = array_column($st->fetchAll(PDO::FETCH_ASSOC), 'v');
        }
        echo json_encode(['ok' => true, 'suggestions' => $out]);
        exit;
    }

    // -----------------------------------------------------------------------
    // FIND — "where is my Barolo?"
    // -----------------------------------------------------------------------
    if ($action === 'find') {
        $q = trim((string)($in['q'] ?? ''));
        if ($q === '') fail('q required');
        $like = '%' . $q . '%';

        $sql = "SELECT id, name, winery, vintage, quantity, photo_path,
                       loc_zone, loc_rack, loc_shelf, loc_bin, location
                FROM bottles
                WHERE user_id = ? AND COALESCE(past, 0) = 0
                  AND (name LIKE ? OR winery LIKE ? OR region LIKE ? OR grapes LIKE ?)
                ORDER BY loc_sort_key IS NULL, loc_sort_key
                LIMIT 50";
        $st = $pdo->prepare($sql);
        $st->execute([$userId, $like, $like, $like, $like]);
        $rows = $st->fetchAll(PDO::FETCH_ASSOC);

        foreach ($rows as &$r) {
            $r['located'] = $r['loc_zone'] !== null || $r['loc_rack'] !== null;
        }
        unset($r);

        echo json_encode(['ok' => true, 'results' => $rows]);
        exit;
    }

    // -----------------------------------------------------------------------
    // SET — assign one bottle to a spot.
    // -----------------------------------------------------------------------
    if ($action === 'set') {
        $bottleId = (int)($in['bottle_id'] ?? 0);
        if ($bottleId <= 0) fail('bottle_id required');

        $own = $pdo->prepare("SELECT id FROM bottles WHERE id = ? AND user_id = ? LIMIT 1");
        $own->execute([$bottleId, $userId]);
        if (!$own->fetch()) fail('not found', 404);

        $zone  = loc_part($in['zone'] ?? null, 48);
        $rack  = loc_part($in['rack'] ?? null);
        $shelf = loc_part($in['shelf'] ?? null);
        $bin   = loc_part($in['bin'] ?? null);

        $upd = $pdo->prepare("UPDATE bottles
                              SET loc_zone = ?, loc_rack = ?, loc_shelf = ?, loc_bin = ?,
                                  loc_sort_key = ?, location = ?
                              WHERE id = ? AND user_id = ?");
        $upd->execute([
            $zone, $rack, $shelf, $bin,
            loc_sort_key($rack, $shelf, $bin),
            loc_display($zone, $rack, $shelf, $bin),
            $bottleId, $userId,
        ]);

        echo json_encode([
            'ok'       => true,
            'location' => [
                'zone'    => $zone,
                'rack'    => $rack,
                'shelf'   => $shelf,
                'bin'     => $bin,
                'display' => loc_display($zone, $rack, $shelf, $bin),
            ],
        ]);
        exit;
    }

    // -----------------------------------------------------------------------
    // MOVE — bulk reassign, for when a whole shelf gets rearranged.
    // -----------------------------------------------------------------------
    if ($action === 'move') {
        $from = is_array($in['from'] ?? null) ? $in['from'] : [];
        $to   = is_array($in['to'] ?? null)   ? $in['to']   : [];
        if (!$from) fail('from required');

        $where = ['user_id = ?', 'COALESCE(past, 0) = 0'];
        $args  = [$userId];
        foreach (['zone' => 'loc_zone', 'rack' => 'loc_rack', 'shelf' => 'loc_shelf'] as $k => $col) {
            if (!empty($from[$k])) {
                $where[] = "{$col} = ?";
                $args[]  = loc_part($from[$k], $k === 'zone' ? 48 : 24);
            }
        }

        $zone  = loc_part($to['zone'] ?? $from['zone'] ?? null, 48);
        $rack  = loc_part($to['rack'] ?? null);
        $shelf = loc_part($to['shelf'] ?? null);

        $sel = $pdo->prepare("SELECT id, loc_bin FROM bottles WHERE " . implode(' AND ', $where));
        $sel->execute($args);
        $rows = $sel->fetchAll(PDO::FETCH_ASSOC);

        // Preserve each bottle's bin number through the move — only the rack changes.
        $upd = $pdo->prepare("UPDATE bottles
                              SET loc_zone = ?, loc_rack = ?, loc_shelf = ?,
                                  loc_sort_key = ?, location = ?
                              WHERE id = ? AND user_id = ?");
        $pdo->beginTransaction();
        foreach ($rows as $r) {
            $bin = $r['loc_bin'] !== null ? (string)$r['loc_bin'] : null;
            $upd->execute([
                $zone, $rack, $shelf,
                loc_sort_key($rack, $shelf, $bin),
                loc_display($zone, $rack, $shelf, $bin),
                (int)$r['id'], $userId,
            ]);
        }
        $pdo->commit();

        echo json_encode(['ok' => true, 'moved' => count($rows)]);
        exit;
    }

    fail('unknown action');

} catch (Throwable $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    error_log('[api/v2/location] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'server_error']);
}
