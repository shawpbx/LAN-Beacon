import radioBeaconPy from '../../beacon-package/radio-beacon.py?raw';
import fleetPhp from '../../beacon-package/fleet.php?raw';
import radioBeaconService from '../../beacon-package/radio-beacon.service?raw';
import installScriptSh from '../../beacon-package/install-pistar-wpsd.sh?raw';
import readmeMd from '../../README.md?raw';
import creditsMd from '../../CREDITS.md?raw';
import licenseText from '../../LICENSE?raw';

export interface PackageFileSpec {
  id: string;
  filename: string;
  targetPath: string;
  mode: number;
  modeLabel: string;
  language: string;
  summary: string;
  runtimeNote: string;
  content: string;
}

export const PACKAGE_FILES: PackageFileSpec[] = [
  {
    id: 'radio-beacon.py',
    filename: 'radio-beacon.py',
    targetPath: '/usr/local/sbin/radio-beacon.py',
    mode: 0o755,
    modeLabel: '0755',
    language: 'Python 3',
    summary:
      'Standard-library UDP Multicast (239.255.42.99:49888) and Broadcast daemon with MMDVMHost & gateway parser, 60s peer expiry, RF/DMR/port conflict detection, and atomic /tmp/fleet_peers.json output.',
    runtimeNote: 'Python 3 stdlib only · zero pip dependencies',
    content: radioBeaconPy,
  },
  {
    id: 'fleet.php',
    filename: 'fleet.php',
    targetPath: '/var/www/dashboard/fleet.php',
    mode: 0o644,
    modeLabel: '0644',
    language: 'PHP / HTML / JS',
    summary:
      'Self-contained dark-mode responsive dashboard page with ?json=1 live API endpoint, 5-second AJAX polling, collision alert banner, local hotspot summary card, and LAN peer table.',
    runtimeNote: 'Zero CDN dependencies · works 100% offline',
    content: fleetPhp,
  },
  {
    id: 'radio-beacon.service',
    filename: 'radio-beacon.service',
    targetPath: '/etc/systemd/system/radio-beacon.service',
    mode: 0o644,
    modeLabel: '0644',
    language: 'systemd Unit',
    summary:
      'Systemd service unit with an ExecStartPre hook that automatically restores /var/www/dashboard/fleet.php from /usr/local/share/radio-beacon/fleet.php across Pi-Star/WPSD dashboard updates.',
    runtimeNote: 'Read-only rootfs safe ExecStartPre restoration',
    content: radioBeaconService,
  },
  {
    id: 'install-pistar-wpsd.sh',
    filename: 'install-pistar-wpsd.sh',
    targetPath: 'install-pistar-wpsd.sh',
    mode: 0o755,
    modeLabel: '0755',
    language: 'Bash',
    summary:
      'Read-only filesystem safe installer and uninstaller that detects rpi-rw / mount -o remount,rw /, installs all components, enables systemd, and restores rpi-ro via an EXIT trap.',
    runtimeNote: 'Supports --uninstall · rpi-rw / rpi-ro trap',
    content: installScriptSh,
  },
  {
    id: 'README.md',
    filename: 'README.md',
    targetPath: 'README.md',
    mode: 0o644,
    modeLabel: '0644',
    language: 'Markdown',
    summary:
      'Complete Pi-Star & WPSD installation walkthrough, firewall rules for UDP 49888, update-resilience behavior, and standardized JSON beacon wire specification.',
    runtimeNote: 'Deployment & protocol documentation',
    content: readmeMd,
  },
  {
    id: 'CREDITS.md',
    filename: 'CREDITS.md',
    targetPath: 'CREDITS.md',
    mode: 0o644,
    modeLabel: '0644',
    language: 'Markdown',
    summary:
      'Acknowledgments and inspiration from the open-source amateur radio digital voice community.',
    runtimeNote: 'Project credits & acknowledgments',
    content: creditsMd,
  },
  {
    id: 'LICENSE',
    filename: 'LICENSE',
    targetPath: 'LICENSE',
    mode: 0o644,
    modeLabel: '0644',
    language: 'GNU GPLv3',
    summary: 'GNU General Public License v3.0.',
    runtimeNote: 'GPL-3.0 open-source license',
    content: licenseText,
  },
];
