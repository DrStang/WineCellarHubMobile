<?php
/**
 * cron_drink_window_push.php — generate drink-window alerts and deliver them as push.
 *
 * Replaces cron/cron_cellar_alerts.php (superset of its logic: same cellar_alerts
 * table, same alert_type values, plus at_peak and delivery tracking).
 *
 * Runs hourly. It only sends to users whose *local* time is inside their delivery
 * window, so a single hourly cron covers every timezone without extra scheduling.
 *
 *   0 * * * * /usr/bin/php /var/www/winecellarhub/cron/cron_drink_window_push.php >> /var/log/wine/drink_window_push.log 2>&1
 *
 * Flags:
 *   --dry-run       generate alerts, print what would send, deliver nothing
 *   --user-id=123   restrict to one user (for testing)
 *   --force-send    ignore quiet hours and the weekly cap
 */

declare(strict_types=1);

require __DIR__ . '/../db.php';   // $pdo (user DB), $winelist_pdo (catalog)

$DRY_RUN    = false;
$FORCE_SEND = false;
$ONLY_USER  = null;

foreach ($argv ?? [] as $arg) {
    if ($arg === '--dry-run')    $DRY_RUN = true;
    elseif ($arg === '--force-send') $FORCE_SEND = true;
    elseif (preg_match('/^--user-id=(\d+)$/', $arg, $m)) $ONLY_USER = (int)$m[1];
}

const EXPO_PUSH_URL  = 'https://exp.host/--/api/v2/push/send';
const EXPO_BATCH_MAX = 100;

function logln(string $s): void { echo '[' . date('Y-m-d H:i:s') . "] $s\n"; }

// ===========================================================================
// STEP 1 — Generate alerts
// ===========================================================================
//
// Drink windows live in two places: bottles.drink_from/drink_to (set by the web
// app) and bottle_ai_insights (populated from wines_ai by refresh_bottle_ai.php).
// COALESCE bottles first — a value the user typed beats a value the model guessed.
//
// Three states, matching the app's maturity ramp:
//   peak_nearing : drink_from is within the user's lead window but not reached
//   at_peak      : today sits between drink_from and drink_to
//   past_peak    : today is past drink_to
//
// The 90-day dedupe means a bottle that sits at peak for six years generates one
// at_peak alert per quarter, not one per night.

$genSql = "
INSERT INTO cellar_alerts (user_id, bottle_id, alert_type, created_at)
SELECT x.user_id, x.bottle_id, x.alert_type, NOW()
FROM (
    SELECT b.user_id,
           b.id AS bottle_id,
           CASE
             WHEN df IS NOT NULL AND df > CURDATE()
                  AND DATEDIFF(df, CURDATE()) <= COALESCE(p.lead_days, 60)
               THEN 'peak_nearing'
             WHEN df IS NOT NULL AND df <= CURDATE()
                  AND (dt IS NULL OR dt >= CURDATE())
               THEN 'at_peak'
             WHEN dt IS NOT NULL AND dt < CURDATE()
                  AND COALESCE(p.past_peak, 1) = 1
               THEN 'past_peak'
             ELSE NULL
           END AS alert_type
    FROM (
        SELECT b0.id, b0.user_id,
               COALESCE(b0.drink_from, ai.drink_from) AS df,
               COALESCE(b0.drink_to,   ai.drink_to)   AS dt
        FROM bottles b0
        LEFT JOIN bottle_ai_insights ai ON ai.bottle_id = b0.id
        WHERE COALESCE(b0.past, 0) = 0
          AND COALESCE(b0.quantity, 1) > 0
    ) b
    LEFT JOIN user_notification_prefs p ON p.user_id = b.user_id
    WHERE COALESCE(p.drink_window, 1) = 1
      %USER_FILTER%
) x
WHERE x.alert_type IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM cellar_alerts a
      WHERE a.user_id = x.user_id
        AND a.bottle_id = x.bottle_id
        AND a.alert_type = x.alert_type
        AND a.created_at >= DATE_SUB(NOW(), INTERVAL 90 DAY)
  )
";

$genSql = str_replace(
    '%USER_FILTER%',
    $ONLY_USER ? 'AND b.user_id = ' . (int)$ONLY_USER : '',
    $genSql
);

try {
    $generated = $pdo->exec($genSql);
    logln("generated {$generated} new alert(s)");
} catch (Throwable $e) {
    logln('ERROR generating alerts: ' . $e->getMessage());
    exit(1);
}

// ===========================================================================
// STEP 2 — Decide who gets a push right now
// ===========================================================================

$pendingSql = "
SELECT a.id AS alert_id, a.user_id, a.bottle_id, a.alert_type,
       b.name, b.winery, b.vintage,
       b.loc_zone, b.loc_rack, b.loc_shelf, b.loc_bin,
       COALESCE(p.quiet_hour_start, 21) AS quiet_start,
       COALESCE(p.quiet_hour_end, 9)    AS quiet_end,
       COALESCE(p.max_per_week, 2)      AS max_per_week
FROM cellar_alerts a
JOIN bottles b ON b.id = a.bottle_id AND b.user_id = a.user_id
LEFT JOIN user_notification_prefs p ON p.user_id = a.user_id
WHERE a.notified_at IS NULL
  AND a.dismissed_at IS NULL
  AND a.created_at >= DATE_SUB(NOW(), INTERVAL 14 DAY)
  AND COALESCE(b.past, 0) = 0
  " . ($ONLY_USER ? 'AND a.user_id = ' . (int)$ONLY_USER : '') . "
ORDER BY a.user_id, FIELD(a.alert_type, 'at_peak', 'past_peak', 'peak_nearing'), a.created_at
";

$pending = $pdo->query($pendingSql)->fetchAll(PDO::FETCH_ASSOC);
if (!$pending) { logln('nothing pending'); exit(0); }

// Group by user.
$byUser = [];
foreach ($pending as $row) {
    $byUser[(int)$row['user_id']][] = $row;
}
logln(count($pending) . ' pending alert(s) across ' . count($byUser) . ' user(s)');

// Devices, keyed by user.
$devSt = $pdo->query("
    SELECT user_id, push_token, COALESCE(timezone, 'UTC') AS timezone
    FROM user_devices
    WHERE disabled_at IS NULL
");
$devices = [];
foreach ($devSt->fetchAll(PDO::FETCH_ASSOC) as $d) {
    $devices[(int)$d['user_id']][] = $d;
}

/** Is the user's local time inside their allowed delivery window? */
function within_delivery_window(string $tz, int $quietStart, int $quietEnd): bool {
    try {
        $hour = (int)(new DateTime('now', new DateTimeZone($tz)))->format('G');
    } catch (Throwable $e) {
        $hour = (int)gmdate('G');
    }
    // Quiet period wraps midnight when start > end (e.g. 21:00 -> 09:00).
    $quiet = $quietStart > $quietEnd
        ? ($hour >= $quietStart || $hour < $quietEnd)
        : ($hour >= $quietStart && $hour < $quietEnd);
    return !$quiet;
}

/** How many pushes has this user had in the last 7 days? */
function sent_this_week(PDO $pdo, int $userId): int {
    $st = $pdo->prepare("
        SELECT COUNT(DISTINCT DATE(notified_at))
        FROM cellar_alerts
        WHERE user_id = ? AND notified_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
    ");
    $st->execute([$userId]);
    return (int)$st->fetchColumn();
}

/** "Rack A · Shelf 3" from whichever location parts exist. */
function location_label(array $r): string {
    $parts = array_filter([
        $r['loc_rack']  ? 'Rack ' . $r['loc_rack']   : null,
        $r['loc_shelf'] ? 'Shelf ' . $r['loc_shelf'] : null,
        $r['loc_bin']   ? 'Bin ' . $r['loc_bin']     : null,
    ]);
    if (!$parts && !empty($r['loc_zone'])) return (string)$r['loc_zone'];
    return implode(' · ', $parts);
}

/** Display name for a bottle row. */
function bottle_label(array $r): string {
    $bits = array_filter([
        $r['vintage'] ?: null,
        $r['winery']  ?: null,
        $r['name']    ?: null,
    ]);
    $label = implode(' ', $bits);
    return $label !== '' ? $label : 'A bottle in your cellar';
}

// ===========================================================================
// STEP 3 — Compose one digest per user
// ===========================================================================

$messages   = [];   // Expo payloads
$alertIdMap = [];   // push_token => [alert_id, ...]  so we can mark on success

foreach ($byUser as $userId => $rows) {
    if (empty($devices[$userId])) {
        logln("user {$userId}: no active device, skipping");
        continue;
    }

    $quietStart = (int)$rows[0]['quiet_start'];
    $quietEnd   = (int)$rows[0]['quiet_end'];
    $maxWeek    = (int)$rows[0]['max_per_week'];

    if (!$FORCE_SEND && $maxWeek > 0 && sent_this_week($pdo, $userId) >= $maxWeek) {
        logln("user {$userId}: weekly cap reached, holding " . count($rows) . ' alert(s)');
        continue;
    }
    if ($maxWeek === 0 && !$FORCE_SEND) continue;

    // Lead with the most actionable state the user has waiting.
    $atPeak   = array_values(array_filter($rows, fn($r) => $r['alert_type'] === 'at_peak'));
    $nearing  = array_values(array_filter($rows, fn($r) => $r['alert_type'] === 'peak_nearing'));
    $pastPeak = array_values(array_filter($rows, fn($r) => $r['alert_type'] === 'past_peak'));

    if ($atPeak) {
        $lead   = $atPeak[0];
        $others = count($atPeak) - 1;
        $title  = 'Ready to drink';
        $body   = bottle_label($lead);
        $loc    = location_label($lead);
        if ($loc !== '') $body .= " — {$loc}";
        if ($others > 0) $body .= $others === 1
            ? ' and 1 more are at peak.'
            : " and {$others} more are at peak.";
        else $body .= ' is in its window.';
        $deepLink = 'winecellarhub://bottle/' . (int)$lead['bottle_id'];
    } elseif ($pastPeak) {
        $lead   = $pastPeak[0];
        $others = count($pastPeak) - 1;
        $title  = 'Past its window';
        $body   = bottle_label($lead)
            . ($others > 0 ? " and {$others} more are past peak. Worth checking." : ' is past peak.');
        $deepLink = 'winecellarhub://alerts';
    } else {
        $lead   = $nearing[0];
        $others = count($nearing) - 1;
        $title  = 'Coming into its own';
        $body   = bottle_label($lead)
            . ($others > 0 ? " and {$others} more are approaching peak." : ' is approaching peak.');
        $deepLink = 'winecellarhub://alerts';
    }

    foreach ($devices[$userId] as $device) {
        if (!$FORCE_SEND && !within_delivery_window($device['timezone'], $quietStart, $quietEnd)) {
            continue;   // try again on the next hourly run
        }
        $messages[] = [
            'to'       => $device['push_token'],
            'title'    => $title,
            'body'     => $body,
            'sound'    => 'default',
            'badge'    => count($rows),
            'priority' => 'normal',
            'channelId'=> 'drink-window',
            'data'     => [
                'type'      => 'drink_window',
                'url'       => $deepLink,
                'bottle_id' => (int)$lead['bottle_id'],
                'count'     => count($rows),
            ],
        ];
        $alertIdMap[$device['push_token']] = array_map(fn($r) => (int)$r['alert_id'], $rows);
    }
}

if (!$messages) { logln('no messages to send this hour'); exit(0); }
logln(count($messages) . ' message(s) queued');

if ($DRY_RUN) {
    foreach ($messages as $m) {
        logln("DRY  {$m['to']}  {$m['title']} :: {$m['body']}");
    }
    exit(0);
}

// ===========================================================================
// STEP 4 — Deliver via Expo, then mark alerts as notified
// ===========================================================================

/** POST one batch to Expo. Returns the decoded `data` array or null. */
function expo_send(array $batch): ?array {
    $ch = curl_init(EXPO_PUSH_URL);
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 30,
        CURLOPT_HTTPHEADER     => [
            'Content-Type: application/json',
            'Accept: application/json',
            'Accept-Encoding: gzip, deflate',
        ],
        CURLOPT_POSTFIELDS     => json_encode($batch, JSON_UNESCAPED_SLASHES),
    ]);
    $raw  = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err  = curl_error($ch);
    curl_close($ch);

    if ($raw === false || $code >= 400) {
        logln("expo HTTP {$code} {$err} " . substr((string)$raw, 0, 300));
        return null;
    }
    $json = json_decode((string)$raw, true);
    return is_array($json['data'] ?? null) ? $json['data'] : null;
}

$markSt = $pdo->prepare("UPDATE cellar_alerts SET notified_at = NOW() WHERE id = ?");
$failSt = $pdo->prepare("UPDATE user_devices
                         SET failure_count = failure_count + 1,
                             disabled_at = CASE WHEN failure_count + 1 >= 3 THEN NOW() ELSE NULL END
                         WHERE push_token = ?");
$okSt   = $pdo->prepare("UPDATE user_devices SET failure_count = 0, last_seen_at = NOW()
                         WHERE push_token = ?");
$killSt = $pdo->prepare("UPDATE user_devices SET disabled_at = NOW() WHERE push_token = ?");

$sent = 0; $failed = 0;

foreach (array_chunk($messages, EXPO_BATCH_MAX) as $batch) {
    $tickets = expo_send($batch);
    if ($tickets === null) { $failed += count($batch); continue; }

    // Tickets come back positionally aligned with the batch we sent.
    foreach ($batch as $i => $msg) {
        $ticket = $tickets[$i] ?? null;
        $token  = $msg['to'];

        if (($ticket['status'] ?? '') === 'ok') {
            $okSt->execute([$token]);
            foreach ($alertIdMap[$token] ?? [] as $alertId) $markSt->execute([$alertId]);
            $sent++;
            continue;
        }

        $errCode = $ticket['details']['error'] ?? ($ticket['message'] ?? 'unknown');
        $failed++;

        if ($errCode === 'DeviceNotRegistered') {
            // The app was uninstalled or the token was rotated. Retire it now
            // rather than burning retries on a token that will never deliver.
            $killSt->execute([$token]);
            logln("retired token {$token} (DeviceNotRegistered)");
        } else {
            $failSt->execute([$token]);
            logln("send failed {$token}: {$errCode}");
        }
    }
}

logln("done — sent {$sent}, failed {$failed}");