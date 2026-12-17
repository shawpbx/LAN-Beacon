#!/usr/bin/env python3
"""
Pi-Star / WPSD LAN Fleet UDP Beacon Daemon (/usr/local/sbin/radio-beacon.py)

Zero-dependency Python 3 standard-library daemon that broadcasts local MMDVMHost
and gateway telemetry over UDP Multicast (239.255.42.99:49888) and Subnet
Broadcast (255.255.255.255:49888), discovers interoperable LAN radio nodes
(Pi-Star, WPSD, AllStarLink, DVSwitch-Console, OverWatch-Radio-Console,
DockStar), runs RF/ID/port conflict detection, and atomically writes fleet
state to /tmp/fleet_peers.json.
"""

import configparser
import json
import os
import re
import signal
import socket
import struct
import sys
import tempfile
import threading
import time
import uuid

# ---------------------------------------------------------------------------
# Protocol & Runtime Constants
# ---------------------------------------------------------------------------
MULTICAST_GROUP = "239.255.42.99"
BROADCAST_ADDR = "255.255.255.255"
UDP_PORT = 49888

BEACON_INTERVAL_SEC = 10.0
PEER_EXPIRY_SEC = 60.0
CONFIG_REFRESH_SEC = 30.0
STATE_FLUSH_INTERVAL_SEC = 2.0

STATE_FILE = "/tmp/fleet_peers.json"
MMDVMHOST_PATH = "/etc/mmdvmhost"
GATEWAY_FILES = {
    "ysfgateway": "/etc/ysfgateway",
    "dmrgateway": "/etc/dmrgateway",
    "p25gateway": "/etc/p25gateway",
    "nxdngateway": "/etc/nxdngateway",
}
WPSD_RELEASE_PATH = "/etc/WPSD-release"
PISTAR_RELEASE_PATH = "/etc/pistar-release"

RF_CONFLICT_TOLERANCE_MHZ = 0.025
RF_SAME_CHANNEL_TOLERANCE_MHZ = 0.001
PORT_KEYS = ("LocalPort", "RemotePort", "RptPort")

MODE_SECTIONS = (
    ("DMR", "DMR"),
    ("System Fusion", "System Fusion"),
    ("P25", "P25"),
    ("NXDN", "NXDN"),
    ("D-Star", "D-Star"),
)

BEACON_SCHEMA_VERSION = 1


# ---------------------------------------------------------------------------
# Utility Helpers
# ---------------------------------------------------------------------------
def get_stable_instance_id(hostname: str) -> str:
    """Derive a deterministic UUID for this host so restarts do not spawn ghost peers."""
    seed_parts = [hostname]
    for path in ("/etc/machine-id", "/var/lib/dbus/machine-id"):
        try:
            with open(path, "r", encoding="utf-8", errors="ignore") as fh:
                val = fh.read().strip()
                if val:
                    seed_parts.append(val)
                    break
        except OSError:
            pass
    if len(seed_parts) == 1:
        seed_parts.append(str(uuid.getnode()))
    return str(uuid.uuid5(uuid.NAMESPACE_DNS, "radio-beacon:" + ":".join(seed_parts)))


def get_local_ip() -> str:
    """Determine the primary non-loopback LAN IPv4 address without sending packets."""
    candidates = [
        ("10.255.255.255", 1),
        ("192.168.255.255", 1),
        ("1.1.1.1", 80),
        (MULTICAST_GROUP, UDP_PORT),
    ]
    for target_ip, target_port in candidates:
        sock = None
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            sock.settimeout(0.2)
            sock.connect((target_ip, target_port))
            ip = sock.getsockname()[0]
            if ip and not ip.startswith("127.") and ip != "0.0.0.0":
                return ip
        except OSError:
            pass
        finally:
            if sock is not None:
                try:
                    sock.close()
                except OSError:
                    pass
    try:
        ip = socket.gethostbyname(socket.gethostname())
        if ip and not ip.startswith("127."):
            return ip
    except OSError:
        pass
    return "127.0.0.1"


def get_system_uptime_sec() -> int:
    """Read Linux system uptime in whole seconds from /proc/uptime."""
    try:
        with open("/proc/uptime", "r", encoding="utf-8") as fh:
            raw = fh.read().strip().split()[0]
            return int(float(raw))
    except (OSError, ValueError, IndexError):
        return 0


def parse_ini_file(path: str):
    """Parse an INI file with strict=False and disabled interpolation."""
    if not os.path.isfile(path):
        return None
    cp = configparser.ConfigParser(strict=False, interpolation=None)
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            cp.read_file(fh)
        return cp
    except (OSError, configparser.Error):
        return None


def find_section(cp: configparser.ConfigParser, target_name: str):
    """Case-insensitive section lookup returning the actual section name or None."""
    target_lower = target_name.strip().lower()
    for sec in cp.sections():
        if sec.strip().lower() == target_lower:
            return sec
    return None


def get_ini_value(cp: configparser.ConfigParser, section: str, key: str, default: str = "") -> str:
    """Case-insensitive section + key lookup with whitespace stripping."""
    sec = find_section(cp, section)
    if sec is None:
        return default
    try:
        val = cp.get(sec, key, fallback=default)
        return val.strip() if isinstance(val, str) else default
    except configparser.Error:
        return default


def hz_to_mhz(raw_value: str):
    """Convert a frequency string (Hz or MHz) to float MHz rounded to 5 decimals."""
    if not raw_value:
        return None
    try:
        num = float(raw_value.strip())
    except ValueError:
        return None
    if num <= 0:
        return None
    # MMDVMHost stores frequencies in Hz (e.g. 438800000). Guard if already MHz.
    if num > 10000.0:
        return round(num / 1_000_000.0, 5)
    return round(num, 5)


def normalize_timestamp(ts) -> float:
    """Normalize epoch timestamps from Python (seconds) or Node.js (milliseconds)."""
    try:
        val = float(ts)
    except (TypeError, ValueError):
        return time.time()
    if val > 1e12:
        val = val / 1000.0
    if val <= 0:
        return time.time()
    return val


# ---------------------------------------------------------------------------
# Pi-Star / WPSD Config Extraction
# ---------------------------------------------------------------------------
def detect_hotspot_software() -> str:
    """Detect whether the host runs WPSD or Pi-Star from release files."""
    if os.path.isfile(WPSD_RELEASE_PATH):
        version = ""
        dashboard_ver = ""
        try:
            with open(WPSD_RELEASE_PATH, "r", encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    line = line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    k = k.strip().lower()
                    v = v.strip().strip('"').strip("'")
                    if k in ("wpsd_ver", "version") and v:
                        version = v
                    elif k in ("dash_ver", "dashboard_ver") and v:
                        dashboard_ver = v
        except OSError:
            pass
        detail = version or dashboard_ver
        return f"WPSD {detail}".strip() if detail else "WPSD"

    if os.path.isfile(PISTAR_RELEASE_PATH):
        version = ""
        try:
            with open(PISTAR_RELEASE_PATH, "r", encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    line = line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    k = k.strip().lower()
                    v = v.strip().strip('"').strip("'")
                    if k == "version" and v:
                        version = v
                        break
        except OSError:
            pass
        return f"Pi-Star {version}".strip() if version else "Pi-Star"

    return "Linux MMDVM"


def read_gateway_ports() -> dict:
    """
    Scan /etc/ysfgateway, /etc/dmrgateway, /etc/p25gateway, /etc/nxdngateway
    and extract active UDP ports (LocalPort, RemotePort, RptPort).
    """
    ports = {}
    key_lookup = {k.lower(): k for k in PORT_KEYS}

    for gw_name, gw_path in GATEWAY_FILES.items():
        cp = parse_ini_file(gw_path)
        if cp is None:
            continue
        for sec in cp.sections():
            # Respect explicit Enabled=0 on optional gateway network sections
            enabled_val = cp.get(sec, "Enabled", fallback=None)
            if enabled_val is None:
                enabled_val = cp.get(sec, "Enable", fallback=None)
            if enabled_val is not None and enabled_val.strip() in ("0", "false", "False"):
                continue

            for raw_key, raw_val in cp.items(sec):
                canonical_key = key_lookup.get(raw_key.strip().lower())
                if not canonical_key:
                    continue
                val_str = raw_val.strip()
                if not val_str:
                    continue
                try:
                    port_num = int(val_str)
                except ValueError:
                    continue
                if 1 <= port_num <= 65535:
                    sec_slug = re.sub(r"[^A-Za-z0-9]+", "", sec)
                    label = f"{gw_name}:{sec_slug}.{canonical_key}"
                    ports[label] = port_num
    return ports


def read_local_config(instance_id: str) -> dict:
    """Build the standardized local node beacon dictionary from Pi-Star/WPSD configs."""
    hostname = socket.gethostname()
    ip_address = get_local_ip()
    software = detect_hotspot_software()

    callsign = "N0CALL"
    node_id = ""
    rx_mhz = None
    tx_mhz = None
    color_code = ""
    nac_code = ""
    ran_code = ""
    active_modes = []

    cp = parse_ini_file(MMDVMHOST_PATH)
    if cp is not None:
        callsign = get_ini_value(cp, "General", "Callsign", "N0CALL").upper() or "N0CALL"
        general_id = get_ini_value(cp, "General", "Id", "")
        dmr_id = get_ini_value(cp, "DMR", "Id", "")
        node_id = dmr_id or general_id

        rx_mhz = hz_to_mhz(get_ini_value(cp, "Info", "RXFrequency", ""))
        tx_mhz = hz_to_mhz(get_ini_value(cp, "Info", "TXFrequency", ""))
        color_code = get_ini_value(cp, "DMR", "ColorCode", "")
        nac_code = get_ini_value(cp, "P25", "NAC", "")
        ran_code = get_ini_value(cp, "NXDN", "RAN", "")

        for section_name, display_name in MODE_SECTIONS:
            if get_ini_value(cp, section_name, "Enable", "0") == "1":
                active_modes.append(display_name)

    # Compose toneOrCc summary string
    tone_parts = []
    if color_code and ("DMR" in active_modes or not active_modes):
        tone_parts.append(f"CC {color_code}")
    if nac_code and "P25" in active_modes:
        tone_parts.append(f"NAC {nac_code}")
    if ran_code and "NXDN" in active_modes:
        tone_parts.append(f"RAN {ran_code}")
    tone_or_cc = " / ".join(tone_parts) if tone_parts else (f"CC {color_code}" if color_code else "")

    ports = read_gateway_ports()
    now = round(time.time(), 3)

    return {
        "schemaVersion": BEACON_SCHEMA_VERSION,
        "instanceId": instance_id,
        "nodeId": node_id,
        "callsign": callsign,
        "hostname": hostname,
        "ipAddress": ip_address,
        "software": software,
        "rf": {
            "rxFreqMhz": rx_mhz,
            "txFreqMhz": tx_mhz,
            "toneOrCc": tone_or_cc,
        },
        "activeModes": active_modes,
        "ports": ports,
        "webUiUrl": f"http://{ip_address}/",
        "uptimeSec": get_system_uptime_sec(),
        "lastSeen": now,
    }


# ---------------------------------------------------------------------------
# Interoperable Peer Normalization & Conflict Detection
# ---------------------------------------------------------------------------
def extract_ports_list(ports_field) -> list:
    """
    Normalize a node's 'ports' field across Python and Node.js beacon formats.
    Returns list of tuples: (label: str, port: int).
    """
    result = []
    if isinstance(ports_field, dict):
        for k, v in ports_field.items():
            try:
                p = int(v)
                if 1 <= p <= 65535:
                    result.append((str(k), p))
            except (TypeError, ValueError):
                pass
    elif isinstance(ports_field, list):
        for idx, item in enumerate(ports_field):
            if isinstance(item, int) and 1 <= item <= 65535:
                result.append((f"port_{idx}", item))
            elif isinstance(item, dict):
                raw_p = item.get("port")
                lbl = item.get("name") or item.get("key") or item.get("service") or f"port_{idx}"
                try:
                    p = int(raw_p)
                    if 1 <= p <= 65535:
                        result.append((str(lbl), p))
                except (TypeError, ValueError):
                    pass
    return result


def parse_dmr_id(raw_id) -> tuple:
    """
    Parse a DMR ID into (full_id_str, base_7_digit_str, essid_str_or_none).
    DMR IDs are 7 digits (base) or 9 digits (7-digit base + 2-digit ESSID).
    Returns (None, None, None) if not a valid numeric DMR ID.
    """
    if raw_id is None:
        return (None, None, None)
    digits = re.sub(r"\D+", "", str(raw_id))
    if len(digits) == 7:
        return (digits, digits, None)
    if len(digits) == 9:
        return (digits, digits[:7], digits[7:])
    if len(digits) == 8:
        return (digits, digits[:7], digits[7:])
    return (None, None, None)


def extract_cc_and_nac(tone_or_cc) -> tuple:
    """Extract normalized (color_code, nac) tokens from toneOrCc string/int."""
    if tone_or_cc is None:
        return (None, None)
    text = str(tone_or_cc).strip()
    if not text:
        return (None, None)

    cc = None
    nac = None
    m_cc = re.search(r"\bCC\s*[:=]?\s*(\d{1,2})\b", text, re.IGNORECASE)
    if m_cc:
        cc = m_cc.group(1)
    elif text.isdigit() and 0 <= int(text) <= 15:
        cc = text

    m_nac = re.search(r"\bNAC\s*[:=]?\s*([0-9A-Fa-f]{1,3})\b", text, re.IGNORECASE)
    if m_nac:
        nac = m_nac.group(1).upper()

    return (cc, nac)


def get_node_rf_freqs(node: dict) -> list:
    """Return unique valid RF frequencies (float MHz) for a node."""
    rf = node.get("rf")
    if not isinstance(rf, dict):
        return []
    freqs = []
    for key in ("rxFreqMhz", "txFreqMhz"):
        val = rf.get(key)
        if val is not None:
            try:
                f = float(val)
                if f > 1.0 and f not in freqs:
                    freqs.append(f)
            except (TypeError, ValueError):
                pass
    return freqs


def node_label(node: dict) -> str:
    cs = (node.get("callsign") or "UNKNOWN").strip()
    host = (node.get("hostname") or node.get("ipAddress") or "").strip()
    return f"{cs} ({host})" if host else cs


def detect_conflicts(local_node: dict, peers: list) -> list:
    """
    Evaluate all active LAN nodes (local + discovered peers) for:
      1. RF frequency proximity within +/-0.025 MHz
      2. Duplicate Color Code or NAC on the same RF frequency
      3. Duplicate DMR ID without unique ESSID
      4. Colliding gateway UDP ports
    """
    alerts = []
    nodes = [local_node] + list(peers)
    n = len(nodes)

    for i in range(n):
        for j in range(i + 1, n):
            a = nodes[i]
            b = nodes[j]
            id_a = a.get("instanceId", f"idx-{i}")
            id_b = b.get("instanceId", f"idx-{j}")
            pair_nodes = [
                {
                    "instanceId": id_a,
                    "callsign": a.get("callsign", "UNKNOWN"),
                    "hostname": a.get("hostname", ""),
                    "ipAddress": a.get("ipAddress", ""),
                },
                {
                    "instanceId": id_b,
                    "callsign": b.get("callsign", "UNKNOWN"),
                    "hostname": b.get("hostname", ""),
                    "ipAddress": b.get("ipAddress", ""),
                },
            ]

            # 1 & 2. RF Frequency Proximity (+/-0.025 MHz) & Duplicate CC/NAC
            freqs_a = get_node_rf_freqs(a)
            freqs_b = get_node_rf_freqs(b)
            if freqs_a and freqs_b:
                min_delta = None
                closest_pair = (None, None)
                for fa in freqs_a:
                    for fb in freqs_b:
                        delta = abs(fa - fb)
                        if min_delta is None or delta < min_delta:
                            min_delta = delta
                            closest_pair = (fa, fb)

                if min_delta is not None and min_delta <= RF_CONFLICT_TOLERANCE_MHZ + 1e-9:
                    fa, fb = closest_pair
                    cc_a, nac_a = extract_cc_and_nac((a.get("rf") or {}).get("toneOrCc"))
                    cc_b, nac_b = extract_cc_and_nac((b.get("rf") or {}).get("toneOrCc"))
                    same_freq = min_delta <= RF_SAME_CHANNEL_TOLERANCE_MHZ + 1e-9
                    dup_cc = cc_a is not None and cc_a == cc_b
                    dup_nac = nac_a is not None and nac_a == nac_b

                    if same_freq and (dup_cc or dup_nac):
                        token = f"CC {cc_a}" if dup_cc else f"NAC {nac_a}"
                        alerts.append(
                            {
                                "id": f"rf-cc-{id_a}-{id_b}",
                                "severity": "critical",
                                "type": "duplicate_cc_nac",
                                "title": f"Same-Frequency {token} Collision ({fa:.4f} MHz)",
                                "message": (
                                    f"{node_label(a)} and {node_label(b)} share {fa:.4f} MHz "
                                    f"with identical {token}. Transmissions will co-channel interfere."
                                ),
                                "recommendation": "Separate hotspot frequencies by at least 0.050 MHz or assign distinct Color Codes / NACs.",
                                "nodes": pair_nodes,
                            }
                        )
                    elif same_freq:
                        alerts.append(
                            {
                                "id": f"rf-cochan-{id_a}-{id_b}",
                                "severity": "critical",
                                "type": "rf_overlap",
                                "title": f"Co-Channel RF Overlap ({fa:.4f} MHz)",
                                "message": (
                                    f"{node_label(a)} ({fa:.4f} MHz) and {node_label(b)} ({fb:.4f} MHz) "
                                    f"operate on the same frequency."
                                ),
                                "recommendation": "Move one hotspot at least 0.050 MHz away to prevent local RF desense.",
                                "nodes": pair_nodes,
                            }
                        )
                    else:
                        alerts.append(
                            {
                                "id": f"rf-adj-{id_a}-{id_b}",
                                "severity": "warning",
                                "type": "rf_proximity",
                                "title": f"Adjacent RF Frequency Proximity ({min_delta * 1000:.1f} kHz)",
                                "message": (
                                    f"{node_label(a)} ({fa:.4f} MHz) and {node_label(b)} ({fb:.4f} MHz) "
                                    f"are within +/-25 kHz ({min_delta:.4f} MHz apart)."
                                ),
                                "recommendation": "Increase channel spacing beyond 0.025 MHz (recommended 0.050 MHz+) to avoid receiver splatter.",
                                "nodes": pair_nodes,
                            }
                        )

            # 3. Duplicate DMR ID without Unique ESSID
            full_a, base_a, essid_a = parse_dmr_id(a.get("nodeId"))
            full_b, base_b, essid_b = parse_dmr_id(b.get("nodeId"))
            if full_a and full_b and base_a == base_b:
                if full_a == full_b:
                    alerts.append(
                        {
                            "id": f"dmr-dup-{id_a}-{id_b}",
                            "severity": "critical",
                            "type": "duplicate_dmr_id",
                            "title": f"Duplicate DMR ID Without Unique ESSID ({full_a})",
                            "message": (
                                f"{node_label(a)} and {node_label(b)} both use DMR ID {full_a}. "
                                "BrandMeister and DMR networks reject duplicate concurrent logins."
                            ),
                            "recommendation": f"Append unique 2-digit ESSIDs (e.g., {base_a}01 and {base_a}02) in MMDVMHost.",
                            "nodes": pair_nodes,
                        }
                    )
                elif essid_a is None or essid_b is None:
                    alerts.append(
                        {
                            "id": f"dmr-essid-{id_a}-{id_b}",
                            "severity": "warning",
                            "type": "missing_dmr_essid",
                            "title": f"Shared Base DMR ID Missing ESSID ({base_a})",
                            "message": (
                                f"{node_label(a)} ({full_a}) and {node_label(b)} ({full_b}) share base ID "
                                f"{base_a} while one node lacks a 2-digit ESSID suffix."
                            ),
                            "recommendation": f"Assign explicit 2-digit ESSIDs to every hotspot sharing base ID {base_a}.",
                            "nodes": pair_nodes,
                        }
                    )

            # 4. Colliding Gateway UDP Ports
            ports_a = extract_ports_list(a.get("ports"))
            ports_b = extract_ports_list(b.get("ports"))
            if ports_a and ports_b:
                map_a = {}
                for lbl, p in ports_a:
                    map_a.setdefault(p, []).append(lbl)
                map_b = {}
                for lbl, p in ports_b:
                    map_b.setdefault(p, []).append(lbl)

                shared_ports = sorted(set(map_a.keys()) & set(map_b.keys()))
                same_ip = bool(a.get("ipAddress")) and a.get("ipAddress") == b.get("ipAddress")
                for port_num in shared_ports:
                    lbls_a = ", ".join(map_a[port_num])
                    lbls_b = ", ".join(map_b[port_num])
                    if same_ip:
                        alerts.append(
                            {
                                "id": f"port-bind-{port_num}-{id_a}-{id_b}",
                                "severity": "critical",
                                "type": "gateway_port_collision",
                                "title": f"Same-Host UDP Port {port_num} Bind Collision",
                                "message": (
                                    f"{node_label(a)} ({lbls_a}) and {node_label(b)} ({lbls_b}) "
                                    f"on {a.get('ipAddress')} both declare UDP port {port_num}."
                                ),
                                "recommendation": f"Reassign UDP port {port_num} in one gateway config to prevent socket bind failure.",
                                "nodes": pair_nodes,
                            }
                        )
                    else:
                        alerts.append(
                            {
                                "id": f"port-lan-{port_num}-{id_a}-{id_b}",
                                "severity": "warning",
                                "type": "gateway_port_collision",
                                "title": f"Colliding Gateway UDP Port {port_num} Across LAN",
                                "message": (
                                    f"{node_label(a)} ({lbls_a}) and {node_label(b)} ({lbls_b}) "
                                    f"both use UDP port {port_num}."
                                ),
                                "recommendation": "Ensure distinct LocalPort/RptPort values if sharing NAT port-forwarding or bridge links.",
                                "nodes": pair_nodes,
                            }
                        )

    severity_rank = {"critical": 0, "warning": 1}
    alerts.sort(key=lambda item: (severity_rank.get(item.get("severity", "warning"), 2), item.get("title", "")))
    return alerts


def normalize_peer_packet(payload: dict, sender_ip: str, received_at: float):
    """Validate and normalize an incoming UDP JSON beacon from any fleet console."""
    if not isinstance(payload, dict):
        return None
    instance_id = payload.get("instanceId")
    callsign = payload.get("callsign")
    if not instance_id and not callsign:
        return None

    ip_address = str(payload.get("ipAddress") or sender_ip).strip()
    if not ip_address or ip_address == "0.0.0.0":
        ip_address = sender_ip

    hostname = str(payload.get("hostname") or ip_address).strip()
    if not instance_id:
        instance_id = str(uuid.uuid5(uuid.NAMESPACE_DNS, f"{callsign}:{hostname}:{ip_address}"))

    rf_raw = payload.get("rf") if isinstance(payload.get("rf"), dict) else {}
    rx_mhz = rf_raw.get("rxFreqMhz")
    tx_mhz = rf_raw.get("txFreqMhz")
    try:
        rx_mhz = round(float(rx_mhz), 5) if rx_mhz is not None else None
    except (TypeError, ValueError):
        rx_mhz = None
    try:
        tx_mhz = round(float(tx_mhz), 5) if tx_mhz is not None else None
    except (TypeError, ValueError):
        tx_mhz = None

    active_modes = payload.get("activeModes")
    if not isinstance(active_modes, list):
        active_modes = []
    active_modes = [str(m) for m in active_modes if m]

    web_ui_url = str(payload.get("webUiUrl") or f"http://{ip_address}/").strip()
    if not (web_ui_url.startswith("http://") or web_ui_url.startswith("https://")):
        web_ui_url = f"http://{ip_address}/"

    try:
        uptime_sec = int(float(payload.get("uptimeSec") or 0))
    except (TypeError, ValueError):
        uptime_sec = 0

    return {
        "instanceId": str(instance_id),
        "nodeId": str(payload.get("nodeId") or "").strip(),
        "callsign": str(callsign or "UNKNOWN").strip().upper(),
        "hostname": hostname,
        "ipAddress": ip_address,
        "software": str(payload.get("software") or "Unknown Radio Node").strip(),
        "rf": {
            "rxFreqMhz": rx_mhz,
            "txFreqMhz": tx_mhz,
            "toneOrCc": str(rf_raw.get("toneOrCc") or "").strip(),
        },
        "activeModes": active_modes,
        "ports": payload.get("ports") if isinstance(payload.get("ports"), (dict, list)) else {},
        "webUiUrl": web_ui_url,
        "uptimeSec": uptime_sec,
        "lastSeen": round(received_at, 3),
        "reportedTimestamp": round(normalize_timestamp(payload.get("lastSeen")), 3),
    }


# ---------------------------------------------------------------------------
# Atomic State Persistence
# ---------------------------------------------------------------------------
def write_state_atomic(state_path: str, payload: dict) -> None:
    """Atomically write JSON to /tmp/fleet_peers.json with 0644 permissions."""
    directory = os.path.dirname(state_path) or "/tmp"
    serialized = json.dumps(payload, indent=2, sort_keys=False)
    tmp_path = None
    try:
        fd, tmp_path = tempfile.mkstemp(prefix=".fleet_peers.", suffix=".tmp", dir=directory)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(serialized)
            fh.flush()
            os.fsync(fh.fileno())
        os.chmod(tmp_path, 0o644)
        os.replace(tmp_path, state_path)
        tmp_path = None
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


# ---------------------------------------------------------------------------
# UDP Multicast + Broadcast Fleet Beacon Daemon
# ---------------------------------------------------------------------------
class RadioBeaconDaemon:
    def __init__(self):
        self.stop_event = threading.Event()
        self.lock = threading.Lock()
        self.hostname = socket.gethostname()
        self.instance_id = get_stable_instance_id(self.hostname)
        self.local_node = read_local_config(self.instance_id)
        self.peers = {}  # instanceId -> normalized peer dict
        self.last_config_refresh = time.monotonic()
        self.sock = None

    def _open_socket(self) -> socket.socket:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        if hasattr(socket, "SO_REUSEPORT"):
            try:
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
            except OSError:
                pass
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, struct.pack("b", 2))
        sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_LOOP, struct.pack("b", 1))

        sock.bind(("", UDP_PORT))

        mreq = struct.pack(
            "4s4s",
            socket.inet_aton(MULTICAST_GROUP),
            socket.inet_aton("0.0.0.0"),
        )
        try:
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, mreq)
        except OSError as exc:
            sys.stderr.write(f"[radio-beacon] Warning: multicast join failed ({exc}); broadcast still active.\n")
            sys.stderr.flush()

        sock.settimeout(1.0)
        return sock

    def _refresh_local_node(self, force: bool = False) -> dict:
        now_mono = time.monotonic()
        if force or (now_mono - self.last_config_refresh) >= CONFIG_REFRESH_SEC:
            updated = read_local_config(self.instance_id)
            with self.lock:
                self.local_node = updated
                self.last_config_refresh = now_mono
            return updated

        with self.lock:
            self.local_node["uptimeSec"] = get_system_uptime_sec()
            self.local_node["lastSeen"] = round(time.time(), 3)
            return dict(self.local_node)

    def _broadcast_beacon(self) -> None:
        beacon = self._refresh_local_node()
        raw = json.dumps(beacon, separators=(",", ":")).encode("utf-8")

        for dest_ip in (MULTICAST_GROUP, BROADCAST_ADDR):
            try:
                self.sock.sendto(raw, (dest_ip, UDP_PORT))
            except OSError as exc:
                sys.stderr.write(f"[radio-beacon] Send to {dest_ip}:{UDP_PORT} failed: {exc}\n")
                sys.stderr.flush()

    def _expire_and_persist(self) -> None:
        now = time.time()
        with self.lock:
            expired = [
                pid
                for pid, peer in self.peers.items()
                if (now - float(peer.get("lastSeen", 0))) > PEER_EXPIRY_SEC
            ]
            for pid in expired:
                del self.peers[pid]

            self.local_node["uptimeSec"] = get_system_uptime_sec()
            self.local_node["lastSeen"] = round(now, 3)
            local_snapshot = dict(self.local_node)
            peers_list = sorted(
                self.peers.values(),
                key=lambda p: (p.get("callsign", ""), p.get("hostname", "")),
            )

        alerts = detect_conflicts(local_snapshot, peers_list)
        output = {
            "schemaVersion": BEACON_SCHEMA_VERSION,
            "generatedAt": round(now, 3),
            "multicastGroup": MULTICAST_GROUP,
            "udpPort": UDP_PORT,
            "beaconIntervalSec": int(BEACON_INTERVAL_SEC),
            "peerExpirySec": int(PEER_EXPIRY_SEC),
            "localNode": local_snapshot,
            "peers": peers_list,
            "alerts": alerts,
        }
        try:
            write_state_atomic(STATE_FILE, output)
        except OSError as exc:
            sys.stderr.write(f"[radio-beacon] Failed writing {STATE_FILE}: {exc}\n")
            sys.stderr.flush()

    def _listener_loop(self) -> None:
        while not self.stop_event.is_set():
            try:
                data, addr = self.sock.recvfrom(65535)
            except socket.timeout:
                continue
            except OSError:
                if self.stop_event.is_set():
                    break
                time.sleep(0.5)
                continue

            sender_ip = addr[0]
            try:
                payload = json.loads(data.decode("utf-8", errors="strict"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                continue

            peer = normalize_peer_packet(payload, sender_ip, time.time())
            if peer is None:
                continue
            if peer["instanceId"] == self.instance_id:
                continue

            with self.lock:
                self.peers[peer["instanceId"]] = peer

    def _beacon_loop(self) -> None:
        next_beacon = 0.0
        next_flush = 0.0
        while not self.stop_event.is_set():
            now_mono = time.monotonic()
            if now_mono >= next_beacon:
                self._broadcast_beacon()
                next_beacon = now_mono + BEACON_INTERVAL_SEC
            if now_mono >= next_flush:
                self._expire_and_persist()
                next_flush = now_mono + STATE_FLUSH_INTERVAL_SEC
            self.stop_event.wait(0.5)

    def run(self) -> None:
        self.sock = self._open_socket()
        self._refresh_local_node(force=True)
        self._expire_and_persist()

        listener_thread = threading.Thread(target=self._listener_loop, name="udp-listener", daemon=True)
        beacon_thread = threading.Thread(target=self._beacon_loop, name="udp-beacon", daemon=True)
        listener_thread.start()
        beacon_thread.start()

        sys.stdout.write(
            f"[radio-beacon] Started {self.local_node['callsign']} ({self.local_node['software']}) "
            f"on {self.local_node['ipAddress']} UDP:{UDP_PORT} MCAST:{MULTICAST_GROUP}\n"
        )
        sys.stdout.flush()

        while not self.stop_event.is_set():
            self.stop_event.wait(1.0)

        try:
            self.sock.close()
        except OSError:
            pass
        listener_thread.join(timeout=2.0)
        beacon_thread.join(timeout=2.0)

    def stop(self, *_args) -> None:
        self.stop_event.set()


def main() -> None:
    daemon = RadioBeaconDaemon()
    signal.signal(signal.SIGTERM, daemon.stop)
    signal.signal(signal.SIGINT, daemon.stop)
    daemon.run()


if __name__ == "__main__":
    main()
