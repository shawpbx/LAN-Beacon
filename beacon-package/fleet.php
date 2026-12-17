<?php
/**
 * Pi-Star / WPSD LAN Fleet Status Dashboard (/var/www/dashboard/fleet.php)
 *
 * Self-contained dark-mode status page with zero external CDN dependencies.
 * Supports ?json=1 for live 5-second AJAX polling of /tmp/fleet_peers.json.
 */

$stateFile = '/tmp/fleet_peers.json';

function loadFleetState($path) {
    if (!is_readable($path)) {
        return array(
            'status' => 'unavailable',
            'error' => 'Beacon state file /tmp/fleet_peers.json is not yet available. Ensure radio-beacon.service is running.',
            'generatedAt' => time(),
            'multicastGroup' => '239.255.42.99',
            'udpPort' => 49888,
            'localNode' => null,
            'peers' => array(),
            'alerts' => array(),
        );
    }
    $raw = @file_get_contents($path);
    if ($raw === false || trim($raw) === '') {
        return array(
            'status' => 'unavailable',
            'error' => 'Unable to read /tmp/fleet_peers.json.',
            'generatedAt' => time(),
            'multicastGroup' => '239.255.42.99',
            'udpPort' => 49888,
            'localNode' => null,
            'peers' => array(),
            'alerts' => array(),
        );
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        return array(
            'status' => 'error',
            'error' => 'Malformed JSON in /tmp/fleet_peers.json.',
            'generatedAt' => time(),
            'multicastGroup' => '239.255.42.99',
            'udpPort' => 49888,
            'localNode' => null,
            'peers' => array(),
            'alerts' => array(),
        );
    }
    $decoded['status'] = 'ok';
    return $decoded;
}

if (isset($_GET['json']) && $_GET['json'] === '1') {
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('Pragma: no-cache');
    echo json_encode(loadFleetState($stateFile), JSON_UNESCAPED_SLASHES);
    exit;
}

$initialData = loadFleetState($stateFile);
$initialJson = json_encode($initialData, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_SLASHES);
$hostTitle = 'LAN Fleet Status';
if (isset($initialData['localNode']['callsign']) && $initialData['localNode']['callsign'] !== '') {
    $hostTitle = $initialData['localNode']['callsign'] . ' · LAN Fleet Status';
}
?>
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title><?php echo htmlspecialchars($hostTitle, ENT_QUOTES, 'UTF-8'); ?></title>
<style>
  :root {
    --bg: #0b1117;
    --surface: #121a24;
    --surface-alt: #16202c;
    --border: #243244;
    --text: #e6edf3;
    --muted: #8b9bb0;
    --accent: #38bdf8;
    --ok: #22c55e;
    --warn: #f59e0b;
    --crit: #ef4444;
    --warn-bg: rgba(245, 158, 11, 0.10);
    --warn-border: rgba(245, 158, 11, 0.42);
    --crit-bg: rgba(239, 68, 68, 0.12);
    --crit-border: rgba(239, 68, 68, 0.48);
    --ok-bg: rgba(34, 197, 94, 0.08);
    --ok-border: rgba(34, 197, 94, 0.30);
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: var(--bg);
    color: var(--text);
    font-family: var(--sans);
    font-size: 14px;
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
  .wrap {
    max-width: 1280px;
    margin: 0 auto;
    padding: 20px 20px 44px;
  }
  .topbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 16px;
    border-bottom: 1px solid var(--border);
    margin-bottom: 20px;
  }
  .brand {
    font-size: 19px;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--text);
  }
  .top-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    color: var(--muted);
    font-size: 12.5px;
    font-family: var(--mono);
    font-variant-numeric: tabular-nums;
  }
  .sep { color: #3b4d63; }
  .btn {
    appearance: none;
    background: var(--surface-alt);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 7px 14px;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    transition: background 140ms ease, border-color 140ms ease;
  }
  .btn:hover { background: #1c2938; border-color: #364b65; }
  .btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .top-actions {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .banner-stack {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-bottom: 20px;
  }
  .alert-box {
    border-radius: 8px;
    padding: 13px 16px;
    border: 1px solid var(--border);
    background: var(--surface);
  }
  .alert-box.critical {
    background: var(--crit-bg);
    border-color: var(--crit-border);
  }
  .alert-box.warning {
    background: var(--warn-bg);
    border-color: var(--warn-border);
  }
  .alert-box.nominal {
    background: var(--ok-bg);
    border-color: var(--ok-border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .alert-head {
    display: flex;
    align-items: baseline;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 4px;
  }
  .alert-sev {
    font-family: var(--mono);
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.04em;
  }
  .alert-box.critical .alert-sev { color: #fca5a5; }
  .alert-box.warning .alert-sev { color: #fcd34d; }
  .alert-box.nominal .alert-sev { color: #86efac; }
  .alert-title {
    font-weight: 600;
    color: var(--text);
    font-size: 14px;
  }
  .alert-msg {
    color: #d0dae5;
    font-size: 13px;
    margin: 0;
  }
  .alert-rec {
    color: var(--muted);
    font-size: 12px;
    margin: 5px 0 0;
  }
  .panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    margin-bottom: 20px;
    overflow: hidden;
  }
  .panel-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 18px;
    border-bottom: 1px solid var(--border);
  }
  .panel-title {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
  }
  .panel-sub {
    font-size: 12.5px;
    color: var(--muted);
    font-family: var(--mono);
    font-variant-numeric: tabular-nums;
  }
  .hotspot-grid {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    border-top: none;
  }
  .metric {
    padding: 15px 18px;
    border-right: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
  }
  .metric:nth-child(6n) { border-right: none; }
  .metric-label {
    font-size: 12px;
    color: var(--muted);
    margin-bottom: 4px;
  }
  .metric-val {
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
    font-family: var(--mono);
    font-variant-numeric: tabular-nums;
    word-break: break-word;
  }
  .metric-sub {
    font-size: 12px;
    color: var(--muted);
    margin-top: 3px;
    font-family: var(--mono);
  }
  .hotspot-footer {
    padding: 11px 18px;
    display: flex;
    flex-wrap: wrap;
    gap: 10px 18px;
    font-size: 12.5px;
    color: var(--muted);
    background: #0f1620;
  }
  .hotspot-footer strong {
    color: var(--text);
    font-weight: 600;
  }
  .mono {
    font-family: var(--mono);
    font-variant-numeric: tabular-nums;
  }
  .table-wrap {
    width: 100%;
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    min-width: 820px;
  }
  th {
    text-align: left;
    font-size: 12px;
    font-weight: 600;
    color: var(--muted);
    padding: 11px 14px;
    border-bottom: 1px solid var(--border);
    background: #0f1620;
    white-space: nowrap;
  }
  td {
    padding: 12px 14px;
    border-bottom: 1px solid #1b2635;
    vertical-align: middle;
    font-size: 13px;
  }
  tr:last-child td { border-bottom: none; }
  tbody tr:hover { background: rgba(56, 189, 248, 0.04); }
  .status-cell {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    white-space: nowrap;
    font-size: 12.5px;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    display: inline-block;
    flex-shrink: 0;
  }
  .dot.online { background: var(--ok); }
  .dot.aging { background: var(--warn); }
  .dot.stale { background: var(--crit); }
  .node-cs {
    font-family: var(--mono);
    font-weight: 700;
    font-size: 13.5px;
    color: var(--text);
  }
  .node-host {
    display: block;
    font-size: 12px;
    color: var(--muted);
    font-family: var(--mono);
  }
  .empty-state {
    padding: 36px 20px;
    text-align: center;
    color: var(--muted);
  }
  .empty-state strong {
    display: block;
    color: var(--text);
    font-size: 14px;
    margin-bottom: 6px;
  }
  .search-input {
    background: var(--bg);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 6px 11px;
    font-size: 12.5px;
    min-width: 220px;
  }
  .search-input:focus {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
    border-color: var(--accent);
  }
  .right { text-align: right; }
  @media (max-width: 1024px) {
    .hotspot-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .metric:nth-child(3n) { border-right: none; }
    .metric:nth-child(6n) { border-right: none; }
  }
  @media (max-width: 640px) {
    .wrap { padding: 14px 12px 32px; }
    .hotspot-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .metric:nth-child(2n) { border-right: none; }
    .search-input { width: 100%; min-width: 0; }
  }
</style>
</head>
<body>
<div class="wrap">
  <header class="topbar">
    <div class="brand">LAN Radio Fleet Status</div>
    <div class="top-meta" id="headerMeta">
      <span>239.255.42.99:49888</span>
      <span class="sep">&middot;</span>
      <span id="pollInfo">Polling every 5s</span>
    </div>
    <div class="top-actions">
      <a class="btn" href="/">Hotspot Dashboard</a>
      <a class="btn" href="fleet.php?json=1" target="_blank" rel="noopener noreferrer">Raw JSON</a>
      <button type="button" class="btn" id="refreshBtn">Refresh</button>
    </div>
  </header>

  <section class="banner-stack" id="alertContainer" aria-live="polite"></section>

  <section class="panel" aria-label="This Hotspot">
    <div class="panel-header">
      <h2 class="panel-title">This Hotspot</h2>
      <span class="panel-sub" id="localSubtitle">Loading local node...</span>
    </div>
    <div class="hotspot-grid" id="localGrid"></div>
    <div class="hotspot-footer" id="localFooter"></div>
  </section>

  <section class="panel" aria-label="Discovered Network Nodes">
    <div class="panel-header">
      <div>
        <h2 class="panel-title">Discovered Network Nodes</h2>
        <div class="panel-sub" id="peerCountLabel">0 peers on LAN</div>
      </div>
      <input
        type="search"
        id="peerFilter"
        class="search-input"
        placeholder="Filter callsign, software, IP, mode..."
        aria-label="Filter discovered network nodes"
      />
    </div>
    <div class="table-wrap" id="peersContainer"></div>
  </section>
</div>

<script>
(function () {
  var INITIAL_STATE = <?php echo $initialJson ?: 'null'; ?>;
  var POLL_MS = 5000;
  var currentState = INITIAL_STATE;
  var filterText = '';

  function esc(val) {
    if (val === null || val === undefined) return '';
    return String(val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(url, fallbackIp) {
    var candidate = typeof url === 'string' ? url.trim() : '';
    if (/^https?:\/\/[^\s<>"]+$/i.test(candidate)) {
      return candidate;
    }
    if (fallbackIp) {
      return 'http://' + encodeURIComponent(fallbackIp) + '/';
    }
    return '#';
  }

  function formatFreq(rf) {
    if (!rf || (rf.rxFreqMhz == null && rf.txFreqMhz == null)) {
      return 'No RF (Bridge)';
    }
    var rx = rf.rxFreqMhz != null ? Number(rf.rxFreqMhz).toFixed(4) : '--';
    var tx = rf.txFreqMhz != null ? Number(rf.txFreqMhz).toFixed(4) : '--';
    if (rx === tx) {
      return rx + ' MHz';
    }
    return 'RX ' + rx + ' / TX ' + tx;
  }

  function formatUptime(sec) {
    var s = Math.max(0, Math.floor(Number(sec) || 0));
    var d = Math.floor(s / 86400);
    var h = Math.floor((s % 86400) / 3600);
    var m = Math.floor((s % 3600) / 60);
    if (d > 0) return d + 'd ' + h + 'h ' + m + 'm';
    if (h > 0) return h + 'h ' + m + 'm';
    return m + 'm ' + (s % 60) + 's';
  }

  function formatPorts(ports) {
    if (!ports) return 'None';
    var items = [];
    if (Array.isArray(ports)) {
      for (var i = 0; i < ports.length; i++) {
        var entry = ports[i];
        if (typeof entry === 'number') {
          items.push(String(entry));
        } else if (entry && entry.port) {
          items.push((entry.name || entry.key || 'UDP') + ':' + entry.port);
        }
      }
    } else if (typeof ports === 'object') {
      var keys = Object.keys(ports);
      for (var k = 0; k < keys.length; k++) {
        items.push(keys[k] + '=' + ports[keys[k]]);
      }
    }
    return items.length ? items.join(' · ') : 'None';
  }

  function getPeerStatus(lastSeenSec, refNow) {
    var ts = Number(lastSeenSec) || 0;
    if (ts > 1e12) ts = ts / 1000;
    var age = Math.max(0, Math.round(refNow - ts));
    if (age <= 20) return { cls: 'online', label: 'Online', age: age };
    if (age <= 45) return { cls: 'aging', label: 'Aging', age: age };
    return { cls: 'stale', label: 'Expiring', age: age };
  }

  function renderAlerts(state) {
    var container = document.getElementById('alertContainer');
    if (!state || state.status === 'unavailable' || state.status === 'error') {
      container.innerHTML =
        '<div class="alert-box warning">' +
          '<div class="alert-head">' +
            '<span class="alert-sev">WARNING</span>' +
            '<span class="alert-title">Beacon Daemon Offline or Initializing</span>' +
          '</div>' +
          '<p class="alert-msg">' + esc((state && state.error) || 'Waiting for /tmp/fleet_peers.json.') + '</p>' +
        '</div>';
      return;
    }

    var alerts = Array.isArray(state.alerts) ? state.alerts : [];
    if (alerts.length === 0) {
      var peerCount = Array.isArray(state.peers) ? state.peers.length : 0;
      container.innerHTML =
        '<div class="alert-box nominal">' +
          '<div class="alert-head" style="margin:0">' +
            '<span class="alert-sev">NOMINAL</span>' +
            '<span class="alert-title">No RF, DMR ID, Color Code, or Gateway Port Collisions Detected</span>' +
          '</div>' +
          '<span class="panel-sub">' + (peerCount + 1) + ' active fleet node' + (peerCount === 0 ? '' : 's') + ' verified</span>' +
        '</div>';
      return;
    }

    var html = '';
    for (var i = 0; i < alerts.length; i++) {
      var a = alerts[i];
      var sev = a.severity === 'critical' ? 'critical' : 'warning';
      html +=
        '<div class="alert-box ' + sev + '">' +
          '<div class="alert-head">' +
            '<span class="alert-sev">' + (sev === 'critical' ? 'CRITICAL COLLISION' : 'WARNING') + '</span>' +
            '<span class="alert-title">' + esc(a.title || 'Fleet Conflict') + '</span>' +
          '</div>' +
          '<p class="alert-msg">' + esc(a.message || '') + '</p>' +
          (a.recommendation ? '<p class="alert-rec">Action: ' + esc(a.recommendation) + '</p>' : '') +
        '</div>';
    }
    container.innerHTML = html;
  }

  function renderLocalNode(state) {
    var grid = document.getElementById('localGrid');
    var footer = document.getElementById('localFooter');
    var sub = document.getElementById('localSubtitle');
    var local = state && state.localNode;

    if (!local) {
      sub.textContent = 'Unavailable';
      grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1"><strong>Waiting for local hotspot telemetry</strong>Start radio-beacon.service to populate local MMDVMHost configuration.</div>';
      footer.innerHTML = '';
      return;
    }

    sub.textContent = (local.hostname || 'localhost') + ' · ' + (local.ipAddress || '--') + ' · Up ' + formatUptime(local.uptimeSec);

    var modes = Array.isArray(local.activeModes) && local.activeModes.length ? local.activeModes.join(' · ') : 'None Enabled';
    var rxStr = local.rf && local.rf.rxFreqMhz != null ? Number(local.rf.rxFreqMhz).toFixed(4) + ' MHz' : 'Unconfigured';
    var txStr = local.rf && local.rf.txFreqMhz != null ? Number(local.rf.txFreqMhz).toFixed(4) + ' MHz' : 'Unconfigured';
    var ccStr = (local.rf && local.rf.toneOrCc) ? local.rf.toneOrCc : 'N/A';

    grid.innerHTML =
      '<div class="metric">' +
        '<div class="metric-label">Callsign</div>' +
        '<div class="metric-val">' + esc(local.callsign || 'N0CALL') + '</div>' +
        '<div class="metric-sub">' + esc(local.hostname || '') + '</div>' +
      '</div>' +
      '<div class="metric">' +
        '<div class="metric-label">DMR / Node ID</div>' +
        '<div class="metric-val">' + esc(local.nodeId || 'Unset') + '</div>' +
        '<div class="metric-sub">' + esc(local.ipAddress || '') + '</div>' +
      '</div>' +
      '<div class="metric">' +
        '<div class="metric-label">RX / TX Frequency</div>' +
        '<div class="metric-val">' + esc(rxStr) + '</div>' +
        '<div class="metric-sub">TX ' + esc(txStr) + '</div>' +
      '</div>' +
      '<div class="metric">' +
        '<div class="metric-label">Color Code / Tone</div>' +
        '<div class="metric-val">' + esc(ccStr) + '</div>' +
        '<div class="metric-sub">RF Squelch</div>' +
      '</div>' +
      '<div class="metric">' +
        '<div class="metric-label">Active Modes</div>' +
        '<div class="metric-val" style="font-size:13.5px">' + esc(modes) + '</div>' +
        '<div class="metric-sub">MMDVMHost</div>' +
      '</div>' +
      '<div class="metric">' +
        '<div class="metric-label">OS / Software</div>' +
        '<div class="metric-val" style="font-size:13.5px">' + esc(local.software || 'Unknown') + '</div>' +
        '<div class="metric-sub">Uptime ' + esc(formatUptime(local.uptimeSec)) + '</div>' +
      '</div>';

    footer.innerHTML =
      '<span><strong>Gateway UDP Ports:</strong> <span class="mono">' + esc(formatPorts(local.ports)) + '</span></span>' +
      '<span><strong>Instance ID:</strong> <span class="mono">' + esc(local.instanceId || '--') + '</span></span>';
  }

  function renderPeers(state) {
    var container = document.getElementById('peersContainer');
    var countLabel = document.getElementById('peerCountLabel');
    var peers = (state && Array.isArray(state.peers)) ? state.peers : [];
    var refNow = (state && state.generatedAt) ? Number(state.generatedAt) : (Date.now() / 1000);
    var q = filterText.trim().toLowerCase();

    var filtered = peers.filter(function (p) {
      if (!q) return true;
      var haystack = [
        p.callsign, p.hostname, p.ipAddress, p.software, p.nodeId,
        (p.activeModes || []).join(' '),
        p.rf && p.rf.toneOrCc
      ].join(' ').toLowerCase();
      return haystack.indexOf(q) !== -1;
    });

    countLabel.textContent = filtered.length + ' of ' + peers.length + ' peer node' + (peers.length === 1 ? '' : 's') + ' discovered on LAN';

    if (peers.length === 0) {
      container.innerHTML =
        '<div class="empty-state">' +
          '<strong>No remote fleet nodes discovered yet</strong>' +
          'Listening on UDP 239.255.42.99:49888 and 255.255.255.255:49888 for Pi-Star, WPSD, AllStarLink, DVSwitch, OverWatch, and DockStar beacons.' +
        '</div>';
      return;
    }

    if (filtered.length === 0) {
      container.innerHTML =
        '<div class="empty-state">' +
          '<strong>No nodes match "' + esc(filterText) + '"</strong>' +
          'Clear the search filter to view all discovered LAN nodes.' +
        '</div>';
      return;
    }

    var rows = '';
    for (var i = 0; i < filtered.length; i++) {
      var p = filtered[i];
      var st = getPeerStatus(p.lastSeen, refNow);
      var url = safeUrl(p.webUiUrl, p.ipAddress);
      var modes = Array.isArray(p.activeModes) && p.activeModes.length ? p.activeModes.join(', ') : '--';
      var tone = (p.rf && p.rf.toneOrCc) ? p.rf.toneOrCc : '--';

      rows +=
        '<tr>' +
          '<td>' +
            '<span class="status-cell">' +
              '<span class="dot ' + st.cls + '" aria-hidden="true"></span>' +
              '<span>' + st.label + '</span>' +
            '</span>' +
          '</td>' +
          '<td>' +
            '<span class="node-cs">' + esc(p.callsign || 'UNKNOWN') + '</span>' +
            '<span class="node-host">' + esc(p.hostname || '') + ' · ' + esc(p.ipAddress || '') + '</span>' +
          '</td>' +
          '<td>' + esc(p.software || 'Unknown') + '</td>' +
          '<td class="mono">' + esc(p.nodeId || '--') + '</td>' +
          '<td class="mono">' + esc(formatFreq(p.rf)) + '</td>' +
          '<td class="mono">' + esc(tone) + '</td>' +
          '<td>' + esc(modes) + '</td>' +
          '<td class="mono right">' + st.age + 's ago</td>' +
          '<td class="right">' +
            '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Open Web UI</a>' +
          '</td>' +
        '</tr>';
    }

    container.innerHTML =
      '<table>' +
        '<thead>' +
          '<tr>' +
            '<th>Status</th>' +
            '<th>Callsign / Host</th>' +
            '<th>Software</th>' +
            '<th>Node / DMR ID</th>' +
            '<th>RF Frequency</th>' +
            '<th>CC / NAC</th>' +
            '<th>Active Modes</th>' +
            '<th class="right">Last Seen</th>' +
            '<th class="right">Web UI</th>' +
          '</tr>' +
        '</thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table>';
  }

  function renderAll(state) {
    currentState = state;
    renderAlerts(state);
    renderLocalNode(state);
    renderPeers(state);

    var pollInfo = document.getElementById('pollInfo');
    if (state && state.generatedAt) {
      var d = new Date(Number(state.generatedAt) * 1000);
      pollInfo.textContent = 'Updated ' + d.toLocaleTimeString() + ' · 5s poll';
    }
  }

  function fetchUpdate() {
    fetch('fleet.php?json=1', { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        renderAll(data);
      })
      .catch(function (err) {
        renderAlerts({
          status: 'error',
          error: 'AJAX poll failed: ' + err.message
        });
      });
  }

  document.getElementById('refreshBtn').addEventListener('click', fetchUpdate);
  document.getElementById('peerFilter').addEventListener('input', function (e) {
    filterText = e.target.value || '';
    renderPeers(currentState);
  });

  if (currentState) {
    renderAll(currentState);
  }
  setInterval(fetchUpdate, POLL_MS);
})();
</script>
</body>
</html>
