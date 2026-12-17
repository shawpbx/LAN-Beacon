<img width="2560" height="1440" alt="fleet-LAN_Beacon" src="https://github.com/user-attachments/assets/cd2b4a6f-c54f-456c-a928-53814ddb98b0" />

# LAN Beacon for Pi-Star & WPSD Hotspots

> Just playing around. Please use Pi-Star or WPSD for a production install.

A **zero-dependency Python 3 + PHP** drop-in UDP Fleet Beacon and Status Dashboard engineered specifically for **Pi-Star** and **WPSD** Raspberry Pi hotspots.

It interoperates seamlessly on your LAN with Node.js / TypeScript consoles—including **DVSwitch-Console**, **OverWatch-Radio-Console**, and **DockStar**—using UDP Multicast (`239.255.42.99:49888`) and Subnet Broadcast (`255.255.255.255:49888`).

---

## Package Contents

| File | Installed Target Path | Purpose |
| --- | --- | --- |
| `radio-beacon.py` | `/usr/local/sbin/radio-beacon.py` | Python 3 standard-library UDP multicast + broadcast beacon daemon, MMDVMHost/gateway config parser, peer discovery, and RF/ID/port conflict detector. |
| `fleet.php` | `/var/www/dashboard/fleet.php` | Self-contained, offline-safe, dark-mode responsive fleet status page with `?json=1` live AJAX endpoint (5s polling). |
| `fleet.php` (backup) | `/usr/local/share/radio-beacon/fleet.php` | Master copy automatically restored by `systemd` if a Pi-Star or WPSD dashboard update wipes `/var/www/dashboard/fleet.php`. |
| `radio-beacon.service` | `/etc/systemd/system/radio-beacon.service` | Systemd service with `ExecStartPre` read-only-safe restoration hook. |
| `install-pistar-wpsd.sh` | *(run once)* | Read-only filesystem safe installer & uninstaller (`rpi-rw` / `rpi-ro` aware). |

---

## Installation Instructions (Pi-Star & WPSD)

No `pip` or `apt` packages are required on the hotspot. Everything installs cleanly from `/tmp` (`tmpfs`), even when your Pi-Star or WPSD root filesystem is mounted read-only.

### Option A: Direct Install from GitHub (Recommended)

SSH into your Pi-Star or WPSD hotspot and run:

```bash
ssh pi-star@<HOTSPOT_IP>

git clone https://github.com/shawpbx/LAN-Beacon.git /tmp/LAN-Beacon
cd /tmp/LAN-Beacon
chmod +x install-pistar-wpsd.sh
sudo ./install-pistar-wpsd.sh
```

*(On WPSD images, substitute your SSH username if different from `pi-star`.)*

### Option B: Offline Install via `.tar` Bundle (No Internet on Hotspot)

If your portable hotspot has no internet access, download `pistar-wpsd-lan-beacon.tar` (or clone [https://github.com/shawpbx/LAN-Beacon](https://github.com/shawpbx/LAN-Beacon) on another machine) and copy it over via `scp`:

```bash
# From your workstation:
scp pistar-wpsd-lan-beacon.tar pi-star@<HOTSPOT_IP>:/tmp/

# On the hotspot via SSH:
mkdir -p /tmp/lan-beacon
tar -xf /tmp/pistar-wpsd-lan-beacon.tar -C /tmp/lan-beacon
cd /tmp/lan-beacon
chmod +x install-pistar-wpsd.sh
sudo ./install-pistar-wpsd.sh
```

### What the Installer Does Automatically

1. Detects if `/` is currently mounted read-only (`/proc/mounts`).
2. Remounts `/` read-write using `rpi-rw` (falling back to `mount -o remount,rw /`).
3. Installs `radio-beacon.py` to `/usr/local/sbin/radio-beacon.py` (`0755`).
4. Installs `fleet.php` to `/usr/local/share/radio-beacon/fleet.php` and `/var/www/dashboard/fleet.php` (`0644`, `www-data:www-data`).
5. Installs and enables `radio-beacon.service`, then starts the daemon immediately.
6. Restores `/` back to read-only (`rpi-ro`) via an `EXIT` trap if it started read-only—even if an error occurs.

### Verify the Installation

Check the systemd service and live JSON output:

```bash
# Confirm daemon status
sudo systemctl status radio-beacon.service

# Watch daemon startup & beacon logs
sudo journalctl -u radio-beacon -n 30 --no-pager

# Inspect the tmpfs state file written atomically every 2 seconds
cat /tmp/fleet_peers.json

# Test the PHP JSON endpoint locally
curl -s "http://127.0.0.1/fleet.php?json=1" | python3 -m json.tool
```

Then open the drop-in dashboard in your browser:

- **Fleet Status UI:** `http://<HOTSPOT_IP>/fleet.php`
- **Live JSON API:** `http://<HOTSPOT_IP>/fleet.php?json=1`

---

## Firewall Note (Pi-Star / WPSD `iptables`)

Pi-Star and WPSD enforce strict default firewall rules that may drop inbound LAN UDP packets on port `49888` unless allowed. If your hotspot broadcasts fine but does not see peer beacons, add custom firewall rules to `/root/ipv4.fw`:

```bash
sudo rpi-rw
sudo tee -a /root/ipv4.fw >/dev/null <<'EOF'
# Allow LAN Fleet Beacon UDP Multicast + Broadcast (port 49888)
iptables -A INPUT -p udp --dport 49888 -j ACCEPT
iptables -A OUTPUT -p udp --dport 49888 -j ACCEPT
iptables -A INPUT -d 239.255.42.99/32 -p udp --dport 49888 -j ACCEPT
EOF
sudo pistar-firewall 2>/dev/null || sudo wpsd-firewall 2>/dev/null || sudo systemctl restart pistar-firewall 2>/dev/null || true
sudo rpi-ro
```

---

## Surviving Pi-Star & WPSD Updates

Pi-Star (`pistar-update`) and WPSD (`wpsd-update`) frequently reset `/var/www/dashboard/` via Git, which can remove untracked PHP pages.

`radio-beacon.service` protects against this with an `ExecStartPre` hook that compares `/var/www/dashboard/fleet.php` against `/usr/local/share/radio-beacon/fleet.php`. Whenever the service starts or restarts (including every reboot), if `fleet.php` is missing or modified, systemd temporarily remounts RW (if RO), restores `/var/www/dashboard/fleet.php`, fixes ownership, and returns the filesystem to RO.

You can also trigger restoration manually at any time:

```bash
sudo systemctl restart radio-beacon.service
```

---

## Uninstall

```bash
sudo ./install-pistar-wpsd.sh --uninstall
```

---

## Wire Protocol & Interoperability Schema

- **Transport:** UDP port `49888`
- **Destinations:** Multicast `239.255.42.99` and Subnet Broadcast `255.255.255.255`
- **Beacon Interval:** Every `10` seconds
- **Peer Expiry:** `60` seconds without a heartbeat
- **State Output:** Atomically written to `/tmp/fleet_peers.json` (`tmpfs`, zero SD card wear)

### Standardized JSON Beacon Frame

```json
{
  "schemaVersion": 1,
  "instanceId": "4f2c9a68-6c1d-5b9a-9f8e-2c44a109e71b",
  "nodeId": "310123401",
  "callsign": "W1AW",
  "hostname": "wpsd-shack",
  "ipAddress": "192.168.1.42",
  "software": "WPSD 2026-04-12",
  "rf": {
    "rxFreqMhz": 438.8,
    "txFreqMhz": 438.8,
    "toneOrCc": "CC 1"
  },
  "activeModes": ["DMR", "System Fusion"],
  "ports": {
    "dmrgateway:DMRNetwork1.LocalPort": 62032,
    "ysfgateway:Network.LocalPort": 42000
  },
  "webUiUrl": "http://192.168.1.42/",
  "uptimeSec": 84210,
  "lastSeen": 1765982957.125
}
```

### Automatic Conflict Detection Rules

1. **RF Frequency Proximity (`±0.025 MHz`):** Flags adjacent-channel warnings (`<= 25 kHz` separation) and critical co-channel overlap (`<= 1 kHz`).
2. **Duplicate Color Code / NAC on Same Frequency:** Flags critical collisions when two RF nodes share both a frequency and DMR Color Code or P25 NAC.
3. **Duplicate DMR ID without Unique ESSID:** Flags critical conflicts when two hotspots share the exact same 7-digit or 9-digit DMR ID (valid unique 2-digit ESSIDs like `310123401` vs `310123402` pass cleanly).
4. **Colliding Gateway UDP Ports:** Flags critical bind collisions on the same IP and LAN warnings when multiple gateways share `LocalPort`, `RemotePort`, or `RptPort` values.

---

## License

This project is licensed under the **GNU General Public License v3.0** — see the [LICENSE](LICENSE) file for details.
