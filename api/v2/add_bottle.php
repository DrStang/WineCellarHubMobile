<?php
/**
 * /api/v2/add_bottle.php — Add bottle to inventory with catalog upsert
 *
 * POST /api/v2/add_bottle.php
 * Authorization: Bearer <token> (or session)
 *
 * If user already has a bottle with same wine_id (and same vintage if applicable),
 * increments the quantity instead of creating a duplicate entry.
 *
 * PHASE 4 CHANGES (structured cellar locations):
 *   - Accepts loc_zone / loc_rack / loc_shelf / loc_bin alongside `location`
 *   - Derives `location` from the parts when the client doesn't send one, and
 *     derives the parts from `location` when only the free-text form arrives,
 *     so the web app and the mobile app stay in sync either direction
 *   - Computes loc_sort_key so racks order naturally (A2 before A10)
 *   - Backfills location onto an existing bottle during a quantity increment
 *     if that bottle has no location yet
 *   - Returns `bottle_ids` as well as `bottle_id` so clients can report counts
 */

declare(strict_types=1);

$root = dirname(__DIR__, 2);
require_once $root . '/db.php';
require_once dirname(__DIR__) . '/api_auth_middleware.php';

add_cors_headers();
header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    api_error(405, 'method_not_allowed', 'Only POST is allowed');
}

$userId = get_authenticated_user_id();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function str_or_null($v): ?string {
    if ($v === null) return null;
    $s = trim((string)$v);
    return $s === '' ? null : $s;
}

function dec_or_null($v): ?float {
    if ($v === null || $v === '') return null;
    $f = (float)$v;
    return $f > 0 ? $f : null;
}

function int_or_null($v): ?int {
    if ($v === null || $v === '') return null;
    $i = (int)$v;
    return $i > 0 ? $i : null;
}

function normalize_vintage($v): ?int {
    if ($v === null || $v === '' || $v === 'NV') return null;
    $v = preg_replace('/[^0-9]/', '', (string)$v);
    if (strlen($v) === 4 && $v >= 1900 && $v <= 2100) {
        return (int)$v;
    }
    return null;
}

// --- Location helpers (mirror /api/v2/location.php so both write the same shape)

/** Trim, collapse whitespace, cap length, empty -> null. */
function loc_part($v, int $max = 24): ?string {
    if ($v === null) return null;
    $s = trim((string)$v);
    if ($s === '') return null;
    $s = preg_replace('/\s+/u', ' ', $s);
    return mb_substr($s, 0, $max);
}

/**
 * Zero-padded key so A2 sorts before A10 and Shelf 3 before Shelf 12.
 * Must match loc_sort_key() in location.php exactly, or the two endpoints
 * will produce inconsistent ordering for the same physical spot.
 */
function loc_sort_key(?string $rack, ?string $shelf, ?string $bin): ?string {
    if ($rack === null && $shelf === null && $bin === null) return null;
    return str_pad((string)$rack, 8, ' ', STR_PAD_LEFT)
        . str_pad((string)$shelf, 6, '0', STR_PAD_LEFT)
        . str_pad((string)$bin, 6, '0', STR_PAD_LEFT);
}

/** Human display string written into bottles.location for the web app. */
function loc_display(?string $zone, ?string $rack, ?string $shelf, ?string $bin): ?string {
    $parts = [];
    if ($rack !== null)  $parts[] = 'Rack ' . $rack;
    if ($shelf !== null) $parts[] = 'Shelf ' . $shelf;
    if ($bin !== null)   $parts[] = 'Bin ' . $bin;
    if (!$parts) return $zone;
    $tail = implode(' · ', $parts);
    return $zone !== null ? "{$zone} · {$tail}" : $tail;
}

/**
 * Parse a free-text location into structured parts.
 * Only used when the client sent `location` but no loc_* fields — i.e. the web
 * app, or an older build of the mobile app. Anything unparseable becomes the
 * zone, so nothing is ever lost.
 */
function loc_parse(?string $location): array {
    if ($location === null) return [null, null, null, null];

    $zone = $rack = $shelf = $bin = null;

    if (preg_match('/rack[ \-]?([A-Za-z]+)[ \-]?([0-9]*)/i', $location, $m)) {
        $rack  = strtoupper($m[1]);
        $shelf = $m[2] !== '' ? $m[2] : null;
    }
    if (preg_match('/shelf[ \-]?([0-9]+)/i', $location, $m)) {
        $shelf = $m[1];
    }
    if (preg_match('/bin[ \-]?([0-9]+)/i', $location, $m)) {
        $bin = $m[1];
    }

    if ($rack === null && $shelf === null && $bin === null) {
        // Nothing structured in there — keep the whole string as the zone.
        $zone = loc_part($location, 48);
    } else {
        // Text before the first "rack"/"shelf"/"bin" token is the zone.
        $head = preg_split('/\b(rack|shelf|bin)\b/i', $location)[0] ?? '';
        $head = trim($head, " \t\n\r·,-/");
        $zone = loc_part($head, 48);
    }

    return [$zone, $rack, $shelf, $bin];
}

/**
 * Find existing bottle for user with same wine_id and vintage
 * Returns bottle_id, current quantity, and current location if found.
 */
function find_existing_bottle(PDO $pdo, int $userId, int $wineId, ?int $vintage): ?array {
    if ($vintage !== null) {
        $sql = "SELECT id, COALESCE(quantity, 1) AS quantity, location, loc_zone, loc_rack
                FROM bottles
                WHERE user_id = ? AND wine_id = ? AND vintage = ? AND IFNULL(past, 0) = 0
                ORDER BY id DESC LIMIT 1";
        $stmt = $pdo->prepare($sql);
        $stmt->execute([$userId, $wineId, $vintage]);
    } else {
        $sql = "SELECT id, COALESCE(quantity, 1) AS quantity, location, loc_zone, loc_rack
                FROM bottles
                WHERE user_id = ? AND wine_id = ? AND (vintage IS NULL OR vintage = 0) AND IFNULL(past, 0) = 0
                ORDER BY id DESC LIMIT 1";
        $stmt = $pdo->prepare($sql);
        $stmt->execute([$userId, $wineId]);
    }

    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$row) return null;

    return [
        'id'        => (int)$row['id'],
        'quantity'  => (int)$row['quantity'],
        'has_location' => $row['loc_zone'] !== null || $row['loc_rack'] !== null
            || str_or_null($row['location']) !== null,
    ];
}

function increment_bottle_quantity(PDO $pdo, int $bottleId, int $addQty): int {
    $stmt = $pdo->prepare("UPDATE bottles SET quantity = COALESCE(quantity, 1) + ? WHERE id = ?");
    $stmt->execute([$addQty, $bottleId]);

    $stmt = $pdo->prepare("SELECT quantity FROM bottles WHERE id = ?");
    $stmt->execute([$bottleId]);
    return (int)$stmt->fetchColumn();
}

/**
 * Find or create wine in catalog, return wine_id
 */
function upsert_catalog(PDO $catalog, array $data): array {
    $name = str_or_null($data['name'] ?? '');
    $winery = str_or_null($data['winery'] ?? '');
    $vintage = normalize_vintage($data['vintage'] ?? null);
    $region = str_or_null($data['region'] ?? '');
    $country = str_or_null($data['country'] ?? '');
    $grapes = str_or_null($data['grapes'] ?? '');
    $type = str_or_null($data['type'] ?? '');
    $style = str_or_null($data['style'] ?? '');
    $imageUrl = str_or_null($data['image_url'] ?? '');

    $hadImage = false;

    if (!empty($data['wine_id'])) {
        $wineId = (int)$data['wine_id'];
        $check = $catalog->prepare("SELECT id, (image_url IS NOT NULL AND image_url <> '') AS has_img FROM wines WHERE id = ? LIMIT 1");
        $check->execute([$wineId]);
        $row = $check->fetch(PDO::FETCH_ASSOC);
        if ($row) {
            $hadImage = (bool)$row['has_img'];
            update_catalog_missing_fields($catalog, $wineId, [
                'name' => $name, 'winery' => $winery, 'vintage' => $vintage,
                'region' => $region, 'country' => $country, 'grapes' => $grapes,
                'type' => $type, 'style' => $style, 'image_url' => $imageUrl,
            ]);
            return ['wine_id' => $wineId, 'had_image' => $hadImage, 'created' => false];
        }
    }

    if ($name && $winery) {
        $sql = "SELECT id, (image_url IS NOT NULL AND image_url <> '') AS has_img
                FROM wines
                WHERE LOWER(name) = LOWER(:name)
                  AND LOWER(winery) = LOWER(:winery)";
        $params = [':name' => $name, ':winery' => $winery];

        if ($vintage !== null) {
            $sql .= " AND (vintage = :vintage OR vintage IS NULL)";
            $params[':vintage'] = $vintage;
        }

        $sql .= " ORDER BY CASE WHEN vintage = :vintage2 THEN 0 ELSE 1 END LIMIT 1";
        $params[':vintage2'] = $vintage;

        $stmt = $catalog->prepare($sql);
        $stmt->execute($params);
        $existing = $stmt->fetch(PDO::FETCH_ASSOC);

        if ($existing) {
            $wineId = (int)$existing['id'];
            $hadImage = (bool)$existing['has_img'];
            update_catalog_missing_fields($catalog, $wineId, [
                'vintage' => $vintage, 'region' => $region, 'country' => $country,
                'grapes' => $grapes, 'type' => $type, 'style' => $style, 'image_url' => $imageUrl,
            ]);
            return ['wine_id' => $wineId, 'had_image' => $hadImage, 'created' => false];
        }
    }

    $cols = ['name', 'winery'];
    $vals = [$name, $winery];
    $placeholders = ['?', '?'];

    $optionalCols = [
        'vintage' => $vintage, 'region' => $region, 'country' => $country,
        'grapes' => $grapes, 'type' => $type, 'style' => $style, 'image_url' => $imageUrl
    ];

    foreach ($optionalCols as $col => $val) {
        if ($val !== null) {
            $cols[] = $col;
            $vals[] = $val;
            $placeholders[] = '?';
        }
    }

    $sql = "INSERT INTO wines (" . implode(', ', $cols) . ") VALUES (" . implode(', ', $placeholders) . ")";
    $stmt = $catalog->prepare($sql);
    $stmt->execute($vals);

    return [
        'wine_id' => (int)$catalog->lastInsertId(),
        'had_image' => false,
        'created' => true,
    ];
}

function update_catalog_missing_fields(PDO $catalog, int $wineId, array $data): void {
    $stmt = $catalog->prepare("SELECT * FROM wines WHERE id = ? LIMIT 1");
    $stmt->execute([$wineId]);
    $current = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$current) return;

    $updates = [];
    $params = [':id' => $wineId];

    foreach ($data as $col => $val) {
        if ($val === null || $val === '') continue;
        $currentVal = $current[$col] ?? null;
        $isEmpty = $currentVal === null || $currentVal === '' || $currentVal === 0;
        if ($isEmpty) {
            $updates[] = "`$col` = :$col";
            $params[":$col"] = $val;
        }
    }

    if (!empty($updates)) {
        $sql = "UPDATE wines SET " . implode(', ', $updates) . " WHERE id = :id";
        $stmt = $catalog->prepare($sql);
        $stmt->execute($params);
    }
}

/**
 * Insert a new bottle
 */
function insert_bottle(PDO $pdo, int $userId, array $data, ?int $wineId): int {
    $cols = ['user_id', 'name', 'quantity'];
    $vals = [$userId, $data['name'], $data['quantity'] ?? 1];
    $placeholders = ['?', '?', '?'];

    if ($wineId !== null) {
        $cols[] = 'wine_id';
        $vals[] = $wineId;
        $placeholders[] = '?';
    }

    // Whitelist — anything not named here is silently dropped, so new columns
    // must be added in both places (here and the $bottleData array below).
    $optionalFields = [
        'winery', 'vintage', 'region', 'country', 'grapes', 'type', 'style',
        'price_paid', 'location', 'notes', 'purchase_date', 'image_url',
        'loc_zone', 'loc_rack', 'loc_shelf', 'loc_bin', 'loc_sort_key',
    ];

    foreach ($optionalFields as $col) {
        $val = $data[$col] ?? null;
        if ($val !== null && $val !== '') {
            $cols[] = $col;
            $vals[] = $val;
            $placeholders[] = '?';
        }
    }

    $sql = "INSERT INTO bottles (" . implode(', ', $cols) . ") VALUES (" . implode(', ', $placeholders) . ")";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($vals);

    return (int)$pdo->lastInsertId();
}

// ---------------------------------------------------------------------------
// Main handler
// ---------------------------------------------------------------------------

try {
    $input = json_decode(file_get_contents('php://input'), true);
    if (!$input) {
        $input = $_POST;
    }

    $name = str_or_null($input['name'] ?? '');
    $winery = str_or_null($input['winery'] ?? '');

    if (!$name) {
        api_error(400, 'missing_name', 'Wine name is required');
    }

    $vintage = normalize_vintage($input['vintage'] ?? null);
    $region = str_or_null($input['region'] ?? '');
    $country = str_or_null($input['country'] ?? '');
    $grapes = str_or_null($input['grapes'] ?? '');
    $type = str_or_null($input['type'] ?? '');
    $style = str_or_null($input['style'] ?? '');
    $pricePaid = dec_or_null($input['price_paid'] ?? null);
    $quantity = int_or_null($input['quantity'] ?? 1) ?? 1;
    $wineId = int_or_null($input['wine_id'] ?? null);
    $imageUrl = str_or_null($input['image_url'] ?? '');
    $notes = str_or_null($input['notes'] ?? '');
    $purchaseDate = str_or_null($input['purchase_date'] ?? '');

    // ---- Location: accept either shape, always store both -----------------
    $location = str_or_null($input['location'] ?? '');
    $locZone  = loc_part($input['loc_zone']  ?? null, 48);
    $locRack  = loc_part($input['loc_rack']  ?? null);
    $locShelf = loc_part($input['loc_shelf'] ?? null);
    $locBin   = loc_part($input['loc_bin']   ?? null);

    $hasParts = $locZone !== null || $locRack !== null || $locShelf !== null || $locBin !== null;

    if ($hasParts) {
        // Structured wins. Regenerate the display string so it can never drift
        // from the parts, even if the client sent its own.
        $location = loc_display($locZone, $locRack, $locShelf, $locBin);
    } elseif ($location !== null) {
        // Free text only (web app, or an older mobile build) — derive the parts
        // so the bottle still shows up on the cellar map.
        [$locZone, $locRack, $locShelf, $locBin] = loc_parse($location);
    }

    $locSortKey = loc_sort_key($locRack, $locShelf, $locBin);

    // ---- Catalog upsert ----------------------------------------------------
    $catalogWineId = $wineId;
    $catalogImageUrl = $imageUrl;

    if (isset($winelist_pdo) && $winelist_pdo instanceof PDO) {
        $upsertResult = upsert_catalog($winelist_pdo, [
            'name' => $name, 'winery' => $winery, 'vintage' => $vintage,
            'region' => $region, 'country' => $country, 'grapes' => $grapes,
            'type' => $type, 'style' => $style, 'image_url' => $imageUrl,
            'wine_id' => $wineId,
        ]);

        $catalogWineId = $upsertResult['wine_id'];

        if (!$upsertResult['had_image'] && $imageUrl) {
            $upImg = $winelist_pdo->prepare("UPDATE wines SET image_url = ? WHERE id = ? AND (image_url IS NULL OR image_url = '')");
            $upImg->execute([$imageUrl, $catalogWineId]);
        }

        if (!$imageUrl && $catalogWineId) {
            $imgStmt = $winelist_pdo->prepare("SELECT image_url FROM wines WHERE id = ? LIMIT 1");
            $imgStmt->execute([$catalogWineId]);
            $catalogImageUrl = $imgStmt->fetchColumn() ?: null;
        }
    }

    // ---- Duplicate check ---------------------------------------------------
    $existingBottle = null;
    if ($catalogWineId) {
        $existingBottle = find_existing_bottle($pdo, $userId, $catalogWineId, $vintage);
    }

    if ($existingBottle) {
        $newQuantity = increment_bottle_quantity($pdo, $existingBottle['id'], $quantity);

        // If the user typed a location on this add and the existing row has none,
        // apply it. We deliberately do NOT overwrite an existing location — the
        // user may be filing the new bottles elsewhere, and silently moving the
        // whole stack would be wrong. They can split it from the detail screen.
        if ($location !== null && !$existingBottle['has_location']) {
            $upd = $pdo->prepare("UPDATE bottles
                                  SET location = ?, loc_zone = ?, loc_rack = ?,
                                      loc_shelf = ?, loc_bin = ?, loc_sort_key = ?
                                  WHERE id = ? AND user_id = ?");
            $upd->execute([
                $location, $locZone, $locRack, $locShelf, $locBin, $locSortKey,
                $existingBottle['id'], $userId,
            ]);
        }

        api_success([
            'message'    => "Updated quantity to $newQuantity",
            'bottle_id'  => $existingBottle['id'],
            // Clients count this to phrase their confirmation; an increment
            // touched one row regardless of how many bottles were added.
            'bottle_ids' => [$existingBottle['id']],
            'wine_id'    => $catalogWineId,
            'quantity'   => $newQuantity,
            'added'      => $quantity,
            'location'   => $location,
            'action'     => 'incremented',
        ]);
    } else {
        $bottleData = [
            'name'         => $name,
            'winery'       => $winery,
            'vintage'      => $vintage,
            'region'       => $region,
            'country'      => $country,
            'grapes'       => $grapes,
            'type'         => $type,
            'style'        => $style,
            'price_paid'   => $pricePaid,
            'location'     => $location,
            'loc_zone'     => $locZone,
            'loc_rack'     => $locRack,
            'loc_shelf'    => $locShelf,
            'loc_bin'      => $locBin,
            'loc_sort_key' => $locSortKey,
            'notes'        => $notes,
            'purchase_date'=> $purchaseDate,
            'image_url'    => $imageUrl ?: $catalogImageUrl,
            'quantity'     => $quantity,
        ];

        $bottleId = insert_bottle($pdo, $userId, $bottleData, $catalogWineId);

        api_success([
            'message'    => $quantity > 1 ? "Added $quantity bottles" : 'Bottle added',
            'bottle_id'  => $bottleId,
            'bottle_ids' => [$bottleId],
            'wine_id'    => $catalogWineId,
            'quantity'   => $quantity,
            'added'      => $quantity,
            'location'   => $location,
            'action'     => 'created',
        ]);
    }

} catch (Throwable $e) {
    error_log('[api/v2/add_bottle] Error: ' . $e->getMessage());
    // Don't leak SQL or file paths to the client; the log has the detail.
    api_error(500, 'server_error', 'Failed to add bottle');
}