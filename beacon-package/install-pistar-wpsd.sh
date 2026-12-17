#!/usr/bin/env bash
# ==============================================================================
# Pi-Star / WPSD Read-Only Safe Installer for LAN Fleet UDP Beacon
#
# Installs:
#   - /usr/local/sbin/radio-beacon.py            (Zero-dependency Python 3 daemon)
#   - /usr/local/share/radio-beacon/fleet.php    (Immutable master backup copy)
#   - /var/www/dashboard/fleet.php               (Live PHP status dashboard)
#   - /etc/systemd/system/radio-beacon.service   (Systemd unit with auto-restore)
#
# Usage:
#   sudo ./install-pistar-wpsd.sh
#   sudo ./install-pistar-wpsd.sh --uninstall
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

BIN_DST="/usr/local/sbin/radio-beacon.py"
SHARE_DIR="/usr/local/share/radio-beacon"
BACKUP_PHP="${SHARE_DIR}/fleet.php"
DASHBOARD_DIR="/var/www/dashboard"
DASHBOARD_PHP="${DASHBOARD_DIR}/fleet.php"
SERVICE_DST="/etc/systemd/system/radio-beacon.service"
STATE_FILE="/tmp/fleet_peers.json"

WAS_RO=0
REMOUNTED_RW=0

is_root_ro() {
  awk '$2 == "/" { print $4 }' /proc/mounts | grep -Eq '(^|,)ro(,|$)'
}

remount_rw() {
  if is_root_ro; then
    WAS_RO=1
    echo "[+] Read-only root filesystem detected. Remounting read-write..."
    if command -v rpi-rw >/dev/null 2>&1; then
      rpi-rw
    else
      mount -o remount,rw /
    fi
    REMOUNTED_RW=1
  else
    echo "[+] Root filesystem is already mounted read-write."
  fi
}

cleanup() {
  local exit_code=$?
  if [ "$WAS_RO" -eq 1 ] && [ "$REMOUNTED_RW" -eq 1 ]; then
    echo "[+] Syncing disks and restoring root filesystem to read-only..."
    sync
    if command -v rpi-ro >/dev/null 2>&1; then
      rpi-ro || mount -o remount,ro / || true
    else
      mount -o remount,ro / || true
    fi
  fi
  exit "$exit_code"
}
trap cleanup EXIT

require_root() {
  if [ "${EUID:-$(id -u)}" -ne 0 ]; then
    echo "[!] Please run this installer as root (e.g., sudo $0)" >&2
    exit 1
  fi
}

detect_platform() {
  if [ -f /etc/WPSD-release ]; then
    echo "WPSD"
  elif [ -f /etc/pistar-release ]; then
    echo "Pi-Star"
  else
    echo "Generic Linux"
  fi
}

get_primary_ip() {
  hostname -I 2>/dev/null | awk '{print $1}' || echo "localhost"
}

uninstall_beacon() {
  echo "=== Uninstalling LAN Fleet UDP Beacon ==="
  remount_rw

  if systemctl list-unit-files 2>/dev/null | grep -q '^radio-beacon\.service'; then
    echo "[+] Stopping and disabling radio-beacon.service..."
    systemctl stop radio-beacon.service || true
    systemctl disable radio-beacon.service || true
  fi

  rm -f "$SERVICE_DST" "$BIN_DST" "$DASHBOARD_PHP" "$STATE_FILE"
  rm -rf "$SHARE_DIR"
  systemctl daemon-reload

  echo "[+] Uninstall complete."
}

install_beacon() {
  local platform
  platform="$(detect_platform)"
  echo "=== Installing LAN Fleet UDP Beacon (${platform}) ==="

  # Verify Python 3 is present (standard on Pi-Star & WPSD)
  if ! command -v python3 >/dev/null 2>&1; then
    echo "[!] python3 was not found in PATH. Please install Python 3 first." >&2
    exit 1
  fi

  # Verify source files exist alongside the installer
  for req_file in radio-beacon.py fleet.php radio-beacon.service; do
    if [ ! -f "${SCRIPT_DIR}/${req_file}" ]; then
      echo "[!] Missing required file: ${SCRIPT_DIR}/${req_file}" >&2
      exit 1
    fi
  done

  remount_rw

  echo "[+] Installing Python beacon daemon to ${BIN_DST}..."
  install -d -m 0755 /usr/local/sbin
  install -m 0755 "${SCRIPT_DIR}/radio-beacon.py" "$BIN_DST"

  echo "[+] Installing immutable master copy of fleet.php to ${BACKUP_PHP}..."
  install -d -m 0755 "$SHARE_DIR"
  install -m 0644 "${SCRIPT_DIR}/fleet.php" "$BACKUP_PHP"

  if [ -d "$DASHBOARD_DIR" ]; then
    echo "[+] Installing live dashboard page to ${DASHBOARD_PHP}..."
    install -m 0644 "${SCRIPT_DIR}/fleet.php" "$DASHBOARD_PHP"
    if id -u www-data >/dev/null 2>&1; then
      chown www-data:www-data "$DASHBOARD_PHP"
    fi
  else
    echo "[!] Warning: ${DASHBOARD_DIR} does not exist. Backup stored at ${BACKUP_PHP}; ExecStartPre will restore it once the dashboard directory exists."
  fi

  echo "[+] Installing systemd unit to ${SERVICE_DST}..."
  install -m 0644 "${SCRIPT_DIR}/radio-beacon.service" "$SERVICE_DST"

  echo "[+] Reloading systemd and enabling radio-beacon.service..."
  systemctl daemon-reload
  systemctl enable radio-beacon.service
  systemctl restart radio-beacon.service

  sleep 2
  if systemctl is-active --quiet radio-beacon.service; then
    echo "[+] radio-beacon.service is ACTIVE and running."
  else
    echo "[!] radio-beacon.service failed to start. Inspect logs with: journalctl -u radio-beacon -n 40" >&2
    exit 1
  fi

  local ip_addr
  ip_addr="$(get_primary_ip)"
  echo ""
  echo "=================================================================="
  echo " LAN Fleet UDP Beacon Installed Successfully"
  echo "=================================================================="
  echo " Dashboard URL : http://${ip_addr}/fleet.php"
  echo " JSON Endpoint : http://${ip_addr}/fleet.php?json=1"
  echo " State File    : ${STATE_FILE} (tmpfs)"
  echo " UDP Protocol  : Multicast 239.255.42.99:49888 + Broadcast :49888"
  echo " Service Logs  : journalctl -u radio-beacon -f"
  echo ""
  echo " Note: If Pi-Star/WPSD firewall rules block LAN UDP 49888, add"
  echo "       UDP port 49888 allow rules to /root/ipv4.fw (see README.md)."
  echo "=================================================================="
}

main() {
  require_root
  if [ "${1:-}" = "--uninstall" ]; then
    uninstall_beacon
  else
    install_beacon
  fi
}

main "$@"
