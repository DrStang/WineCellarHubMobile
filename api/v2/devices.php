<?php
/**
 * /api/v2/devices.php — push token registry + notification preferences
 *
 * POST   action=register    { push_token, platform, device_name, app_version, timezone }
 * POST   action=unregister  { push_token }
 * GET    action=prefs
 * POST   action=prefs       { drink_window, lead_days, past_peak, quiet_hour_start,
 *                             quiet_hour_end, max_per_week }
 * GET    action=alerts      -> undismissed alerts, for the in-app inbox
 * POST   action=dismiss     { alert_id }  (or { all: 1 })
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

/** Accept JSON bodies as well as form posts. */
function body_input(): array {
    static $cache = null;
    if ($cache !== null) return $cache;
    $raw = file_get_contents('php://input') ?: '';
    $json = json_decode($raw, true);
    $cache = array_merge($_GET, $_POST, is_array($json) ? $json : []);
    return $cache;
}

function fail(string $msg, int $code = 400): void {
    http_response_code($code);
    echo json_encode(['ok' => false, 'error' => $msg]);
    exit;
}

$in     = body_input();
$action = (string)($in['action'] ?? '');

/** Ensure a prefs row exists, return it. */
function load_prefs(PDO $pdo, int $userId): array {
    $st = $pdo->prepare("SELECT * FROM user_notification_prefs WHERE user_id = ? LIMIT 1");
    $st->execute([$userId]);
    $row = $st->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
        $pdo->prepare("INSERT IGNORE INTO user_notification_prefs (user_id) VALUES (?)")
            ->execute([$userId]);
        $st->execute([$userId]);
        $row = $st->fetch(PDO::FETCH_ASSOC) ?: [];
    }
    return [
        'drink_window'     => (bool)($row['drink_window'] ?? 1),
        'lead_days'        => (int)($row['lead_days'] ?? 60),
        'past_peak'        => (bool)($row['past_peak'] ?? 1),
        'quiet_hour_start' => (int)($row['quiet_hour_start'] ?? 21),
        'quiet_hour_end'   => (int)($row['quiet_hour_end'] ?? 9),
        'max_per_week'     => (int)($row['max_per_week'] ?? 2),
    ];
}

try {
    // -----------------------------------------------------------------------
    if ($action === 'register') {
        $token = trim((string)($in['push_token'] ?? ''));

        // Expo tokens look like ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx].
        // Reject anything else early so we never queue an undeliverable send.
        if (!preg_match('/^Expo(nent)?PushToken\[[A-Za-z0-9_\-]+\]$/', $token)) {
            fail('invalid push_token');
        }

        $platform = in_array($in['platform'] ?? '', ['ios', 'android'], true)
            ? (string)$in['platform'] : null;
        $tz = (string)($in['timezone'] ?? '');
        if ($tz !== '' && !in_array($tz, DateTimeZone::listIdentifiers(), true)) $tz = '';

        // The same physical device can move between accounts (shared iPad, logout /
        // login as someone else). The token is unique, so re-registering must
        // reassign ownership rather than create a duplicate.
        $sql = "INSERT INTO user_devices
                    (user_id, push_token, platform, device_name, app_version, timezone,
                     created_at, last_seen_at)
                VALUES (?,?,?,?,?,?, NOW(), NOW())
                ON DUPLICATE KEY UPDATE
                    user_id       = VALUES(user_id),
                    platform      = VALUES(platform),
                    device_name   = VALUES(device_name),
                    app_version   = VALUES(app_version),
                    timezone      = VALUES(timezone),
                    failure_count = 0,
                    disabled_at   = NULL,
                    last_seen_at  = NOW()";
        $pdo->prepare($sql)->execute([
            $userId,
            $token,
            $platform,
            mb_substr(trim((string)($in['device_name'] ?? '')), 0, 120) ?: null,
            mb_substr(trim((string)($in['app_version'] ?? '')), 0, 32) ?: null,
            $tz ?: null,
        ]);

        echo json_encode(['ok' => true, 'prefs' => load_prefs($pdo, $userId)]);
        exit;
    }

    // -----------------------------------------------------------------------
    if ($action === 'unregister') {
        $token = trim((string)($in['push_token'] ?? ''));
        if ($token === '') fail('push_token required');
        $pdo->prepare("DELETE FROM user_devices WHERE push_token = ? AND user_id = ?")
            ->execute([$token, $userId]);
        echo json_encode(['ok' => true]);
        exit;
    }

    // -----------------------------------------------------------------------
    if ($action === 'prefs' && $_SERVER['REQUEST_METHOD'] === 'GET') {
        echo json_encode(['ok' => true, 'prefs' => load_prefs($pdo, $userId)]);
        exit;
    }

    if ($action === 'prefs') {
        load_prefs($pdo, $userId); // ensure the row exists

        $clamp = fn($v, $lo, $hi) => max($lo, min($hi, (int)$v));
        $sets = [];
        $args = [];

        if (array_key_exists('drink_window', $in)) {
            $sets[] = 'drink_window = ?'; $args[] = (int)(bool)$in['drink_window'];
        }
        if (array_key_exists('past_peak', $in)) {
            $sets[] = 'past_peak = ?'; $args[] = (int)(bool)$in['past_peak'];
        }
        if (array_key_exists('lead_days', $in)) {
            $sets[] = 'lead_days = ?'; $args[] = $clamp($in['lead_days'], 0, 730);
        }
        if (array_key_exists('quiet_hour_start', $in)) {
            $sets[] = 'quiet_hour_start = ?'; $args[] = $clamp($in['quiet_hour_start'], 0, 23);
        }
        if (array_key_exists('quiet_hour_end', $in)) {
            $sets[] = 'quiet_hour_end = ?'; $args[] = $clamp($in['quiet_hour_end'], 0, 23);
        }
        if (array_key_exists('max_per_week', $in)) {
            $sets[] = 'max_per_week = ?'; $args[] = $clamp($in['max_per_week'], 0, 14);
        }

        if ($sets) {
            $args[] = $userId;
            $pdo->prepare("UPDATE user_notification_prefs SET " . implode(', ', $sets)
                . " WHERE user_id = ?")->execute($args);
        }

        echo json_encode(['ok' => true, 'prefs' => load_prefs($pdo, $userId)]);
        exit;
    }

    // -----------------------------------------------------------------------
    if ($action === 'alerts') {
        $sql = "SELECT a.id, a.bottle_id, a.alert_type, a.created_at, a.notified_at,
                       b.name, b.winery, b.vintage, b.type, b.photo_path,
                       b.drink_from, b.drink_to, b.loc_zone, b.loc_rack
                FROM cellar_alerts a
                JOIN bottles b ON b.id = a.bottle_id AND b.user_id = a.user_id
                WHERE a.user_id = ?
                  AND a.dismissed_at IS NULL
                  AND COALESCE(b.past, 0) = 0
                ORDER BY a.created_at DESC
                LIMIT 100";
        $st = $pdo->prepare($sql);
        $st->execute([$userId]);
        echo json_encode(['ok' => true, 'alerts' => $st->fetchAll(PDO::FETCH_ASSOC)]);
        exit;
    }

    if ($action === 'dismiss') {
        if (!empty($in['all'])) {
            $pdo->prepare("UPDATE cellar_alerts SET dismissed_at = NOW()
                           WHERE user_id = ? AND dismissed_at IS NULL")->execute([$userId]);
        } else {
            $id = (int)($in['alert_id'] ?? 0);
            if ($id <= 0) fail('alert_id required');
            $pdo->prepare("UPDATE cellar_alerts SET dismissed_at = NOW()
                           WHERE id = ? AND user_id = ?")->execute([$id, $userId]);
        }
        echo json_encode(['ok' => true]);
        exit;
    }

    fail('unknown action');

} catch (Throwable $e) {
    error_log('[api/v2/devices] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'server_error']);
}
