import React, { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';

interface InstallGuideViewProps {
  onDownloadBundle: () => void;
}

interface CommandBlockProps {
  title: string;
  command: string;
  note?: string;
}

const CommandBlock: React.FC<CommandBlockProps> = ({ title, command, note }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore if clipboard blocked
    }
  };

  return (
    <div className="rounded-lg border border-[#233042] bg-[#111822] overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-[#233042] px-4 py-2.5">
        <span className="text-xs font-semibold text-[#E6EDF3]">{title}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded border border-[#233042] bg-[#16202C] px-2.5 py-1 text-xs text-[#D0DAE5] hover:border-[#364B65] cursor-pointer"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto bg-[#0D141D] p-4 font-mono text-xs leading-relaxed text-[#D0DAE5]">
        {command}
      </pre>
      {note && (
        <div className="border-t border-[#1B2635] px-4 py-2 text-xs text-[#8B9BB0]">{note}</div>
      )}
    </div>
  );
};

export const InstallGuideView: React.FC<InstallGuideViewProps> = ({ onDownloadBundle }) => {
  return (
    <div className="space-y-8 max-w-4xl">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#233042] pb-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E6EDF3]">
            Pi-Star &amp; WPSD Installation Guide
          </h1>
          <p className="mt-1 text-sm text-[#8B9BB0]">
            Read-only filesystem safe deployment with zero pip or internet dependencies. Matches{' '}
            <code className="font-mono text-xs text-[#D0DAE5]">README.md</code> in the repository.
          </p>
        </div>
        <button
          type="button"
          onClick={onDownloadBundle}
          className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          Download .tar Bundle
        </button>
      </div>

      {/* Step 1 */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-[#E6EDF3]">
          01. Direct Install from GitHub (Recommended)
        </h2>
        <p className="text-sm text-[#94A3B8]">
          Clone{' '}
          <a
            href="https://github.com/shawpbx/LAN-Beacon"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sky-400 hover:underline font-mono text-xs"
          >
            https://github.com/shawpbx/LAN-Beacon
          </a>{' '}
          into <code className="font-mono text-xs text-[#D0DAE5]">/tmp</code> (safe on read-only
          root filesystems) and run the installer. It detects{' '}
          <code className="font-mono text-xs text-[#D0DAE5]">rpi-rw</code>, installs all files,
          enables <code className="font-mono text-xs text-[#D0DAE5]">radio-beacon.service</code>,
          and restores <code className="font-mono text-xs text-[#D0DAE5]">rpi-ro</code> via an{' '}
          <code className="font-mono text-xs text-[#D0DAE5]">EXIT</code> trap.
        </p>
        <CommandBlock
          title="Install on Pi-Star or WPSD via SSH"
          command={`ssh pi-star@<HOTSPOT_IP>
git clone https://github.com/shawpbx/LAN-Beacon.git /tmp/LAN-Beacon
cd /tmp/LAN-Beacon/beacon-package
chmod +x install-pistar-wpsd.sh
sudo ./install-pistar-wpsd.sh`}
          note="Replace pi-star with your WPSD SSH username if customized."
        />
      </section>

      {/* Step 2 */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-[#E6EDF3]">
          02. Offline Install via .tar Bundle (Optional)
        </h2>
        <p className="text-sm text-[#94A3B8]">
          For portable hotspots without internet access, download{' '}
          <code className="font-mono text-xs text-[#D0DAE5]">pistar-wpsd-lan-beacon.tar</code>{' '}
          and transfer it via <code className="font-mono text-xs text-[#D0DAE5]">scp</code>:
        </p>
        <CommandBlock
          title="Transfer & Install Offline Archive"
          command={`# From your workstation:
scp pistar-wpsd-lan-beacon.tar pi-star@<HOTSPOT_IP>:/tmp/

# On the hotspot via SSH:
mkdir -p /tmp/lan-beacon
tar -xf /tmp/pistar-wpsd-lan-beacon.tar -C /tmp/lan-beacon
cd /tmp/lan-beacon
chmod +x install-pistar-wpsd.sh
sudo ./install-pistar-wpsd.sh`}
        />
      </section>

      {/* Step 3 */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-[#E6EDF3]">
          03. Verify Daemon Telemetry &amp; Dashboard Endpoint
        </h2>
        <CommandBlock
          title="Verification Commands"
          command={`# Confirm systemd service is running
sudo systemctl status radio-beacon.service

# Inspect beacon logs
sudo journalctl -u radio-beacon -n 30 --no-pager

# Confirm atomic tmpfs state file
cat /tmp/fleet_peers.json

# Test live PHP JSON endpoint
curl -s "http://127.0.0.1/fleet.php?json=1" | python3 -m json.tool`}
          note="Open http://<HOTSPOT_IP>/fleet.php in any browser on your LAN."
        />
      </section>

      {/* Step 4: Firewall */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-[#E6EDF3]">
          04. Allow UDP Port 49888 in Pi-Star / WPSD Firewall (If Needed)
        </h2>
        <p className="text-sm text-[#94A3B8]">
          If your hotspot sends beacons cleanly but does not list remote peers, allow inbound UDP
          multicast and broadcast traffic on port <code className="font-mono text-xs text-[#D0DAE5]">49888</code>{' '}
          in <code className="font-mono text-xs text-[#D0DAE5]">/root/ipv4.fw</code>.
        </p>
        <CommandBlock
          title="Custom /root/ipv4.fw Rules"
          command={`sudo rpi-rw
sudo tee -a /root/ipv4.fw >/dev/null <<'EOF'
# Allow LAN Fleet Beacon UDP Multicast + Broadcast (port 49888)
iptables -A INPUT -p udp --dport 49888 -j ACCEPT
iptables -A OUTPUT -p udp --dport 49888 -j ACCEPT
iptables -A INPUT -d 239.255.42.99/32 -p udp --dport 49888 -j ACCEPT
EOF
sudo pistar-firewall 2>/dev/null || sudo wpsd-firewall 2>/dev/null || true
sudo rpi-ro`}
        />
      </section>

      {/* Step 5: Update Resilience & Uninstall */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-lg border border-[#233042] bg-[#111822] p-5">
          <h3 className="text-sm font-semibold text-[#E6EDF3]">Surviving Dashboard Updates</h3>
          <p className="mt-2 text-xs leading-relaxed text-[#94A3B8]">
            Whenever Pi-Star or WPSD updates overwrite <code className="font-mono text-[#D0DAE5]">/var/www/dashboard/</code>,
            the <code className="font-mono text-[#D0DAE5]">ExecStartPre</code> check in{' '}
            <code className="font-mono text-[#D0DAE5]">radio-beacon.service</code> detects the missing
            file, remounts RW temporarily if needed, restores <code className="font-mono text-[#D0DAE5]">fleet.php</code>{' '}
            from <code className="font-mono text-[#D0DAE5]">/usr/local/share/radio-beacon/fleet.php</code>,
            and returns the filesystem to read-only.
          </p>
        </div>

        <div className="rounded-lg border border-[#233042] bg-[#111822] p-5">
          <h3 className="text-sm font-semibold text-[#E6EDF3]">Clean Uninstallation</h3>
          <p className="mt-2 text-xs leading-relaxed text-[#94A3B8]">
            To stop the daemon and remove all installed binaries, backup copies, dashboard files,
            and systemd units while preserving your read-only filesystem state:
          </p>
          <pre className="mt-3 rounded border border-[#1B2635] bg-[#0D141D] px-3 py-2 font-mono text-xs text-[#D0DAE5]">
            sudo ./install-pistar-wpsd.sh --uninstall
          </pre>
        </div>
      </section>
    </div>
  );
};
