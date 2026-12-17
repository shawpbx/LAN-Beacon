export interface RfConfig {
  rxFreqMhz: number | null;
  txFreqMhz: number | null;
  toneOrCc: string;
}

export interface FleetNode {
  schemaVersion?: number;
  instanceId: string;
  nodeId: string;
  callsign: string;
  hostname: string;
  ipAddress: string;
  software: string;
  rf: RfConfig;
  activeModes: string[];
  ports: Record<string, number>;
  webUiUrl: string;
  uptimeSec: number;
  lastSeen: number; // Unix seconds
}

export interface AlertNodeRef {
  instanceId: string;
  callsign: string;
  hostname: string;
  ipAddress: string;
}

export interface FleetAlert {
  id: string;
  severity: 'critical' | 'warning';
  type:
    | 'duplicate_cc_nac'
    | 'rf_overlap'
    | 'rf_proximity'
    | 'duplicate_dmr_id'
    | 'missing_dmr_essid'
    | 'gateway_port_collision';
  title: string;
  message: string;
  recommendation: string;
  nodes: AlertNodeRef[];
}

export interface FleetState {
  schemaVersion: number;
  status: 'ok' | 'unavailable';
  generatedAt: number;
  multicastGroup: string;
  udpPort: number;
  beaconIntervalSec: number;
  peerExpirySec: number;
  localNode: FleetNode;
  peers: FleetNode[];
  alerts: FleetAlert[];
}

export const MULTICAST_GROUP = '239.255.42.99';
export const BROADCAST_ADDR = '255.255.255.255';
export const UDP_PORT = 49888;
export const BEACON_INTERVAL_SEC = 10;
export const PEER_EXPIRY_SEC = 60;
export const RF_CONFLICT_TOLERANCE_MHZ = 0.025;
export const RF_SAME_CHANNEL_TOLERANCE_MHZ = 0.001;

export function parseDmrId(rawId: string): {
  full: string | null;
  base: string | null;
  essid: string | null;
} {
  const digits = (rawId || '').replace(/\D+/g, '');
  if (digits.length === 7) return { full: digits, base: digits, essid: null };
  if (digits.length === 9) return { full: digits, base: digits.slice(0, 7), essid: digits.slice(7) };
  if (digits.length === 8) return { full: digits, base: digits.slice(0, 7), essid: digits.slice(7) };
  return { full: null, base: null, essid: null };
}

export function extractCcAndNac(toneOrCc: string): { cc: string | null; nac: string | null } {
  const text = (toneOrCc || '').trim();
  if (!text) return { cc: null, nac: null };

  let cc: string | null = null;
  let nac: string | null = null;

  const mCc = text.match(/\bCC\s*[:=]?\s*(\d{1,2})\b/i);
  if (mCc) {
    cc = mCc[1];
  } else if (/^\d{1,2}$/.test(text) && Number(text) <= 15) {
    cc = text;
  }

  const mNac = text.match(/\bNAC\s*[:=]?\s*([0-9A-Fa-f]{1,3})\b/i);
  if (mNac) {
    nac = mNac[1].toUpperCase();
  }

  return { cc, nac };
}

function getNodeRfFreqs(node: FleetNode): number[] {
  const freqs: number[] = [];
  if (node.rf.rxFreqMhz !== null && node.rf.rxFreqMhz > 1) {
    freqs.push(node.rf.rxFreqMhz);
  }
  if (node.rf.txFreqMhz !== null && node.rf.txFreqMhz > 1 && !freqs.includes(node.rf.txFreqMhz)) {
    freqs.push(node.rf.txFreqMhz);
  }
  return freqs;
}

function nodeLabel(node: FleetNode): string {
  return node.hostname ? `${node.callsign} (${node.hostname})` : node.callsign;
}

export function detectConflicts(localNode: FleetNode, peers: FleetNode[]): FleetAlert[] {
  const alerts: FleetAlert[] = [];
  const nodes = [localNode, ...peers];

  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i];
      const b = nodes[j];
      const pairNodes: AlertNodeRef[] = [
        { instanceId: a.instanceId, callsign: a.callsign, hostname: a.hostname, ipAddress: a.ipAddress },
        { instanceId: b.instanceId, callsign: b.callsign, hostname: b.hostname, ipAddress: b.ipAddress },
      ];

      // 1 & 2. RF Frequency proximity (+/-0.025 MHz) & duplicate CC/NAC
      const freqsA = getNodeRfFreqs(a);
      const freqsB = getNodeRfFreqs(b);
      if (freqsA.length > 0 && freqsB.length > 0) {
        let minDelta = Infinity;
        let closestA = freqsA[0];
        let closestB = freqsB[0];

        for (const fa of freqsA) {
          for (const fb of freqsB) {
            const delta = Math.abs(fa - fb);
            if (delta < minDelta) {
              minDelta = delta;
              closestA = fa;
              closestB = fb;
            }
          }
        }

        if (minDelta <= RF_CONFLICT_TOLERANCE_MHZ + 1e-9) {
          const { cc: ccA, nac: nacA } = extractCcAndNac(a.rf.toneOrCc);
          const { cc: ccB, nac: nacB } = extractCcAndNac(b.rf.toneOrCc);
          const sameFreq = minDelta <= RF_SAME_CHANNEL_TOLERANCE_MHZ + 1e-9;
          const dupCc = ccA !== null && ccA === ccB;
          const dupNac = nacA !== null && nacA === nacB;

          if (sameFreq && (dupCc || dupNac)) {
            const token = dupCc ? `CC ${ccA}` : `NAC ${nacA}`;
            alerts.push({
              id: `rf-cc-${a.instanceId}-${b.instanceId}`,
              severity: 'critical',
              type: 'duplicate_cc_nac',
              title: `Same-Frequency ${token} Collision (${closestA.toFixed(4)} MHz)`,
              message: `${nodeLabel(a)} and ${nodeLabel(b)} share ${closestA.toFixed(4)} MHz with identical ${token}. Transmissions will co-channel interfere.`,
              recommendation: 'Separate hotspot frequencies by at least 0.050 MHz or assign distinct Color Codes / NACs.',
              nodes: pairNodes,
            });
          } else if (sameFreq) {
            alerts.push({
              id: `rf-cochan-${a.instanceId}-${b.instanceId}`,
              severity: 'critical',
              type: 'rf_overlap',
              title: `Co-Channel RF Overlap (${closestA.toFixed(4)} MHz)`,
              message: `${nodeLabel(a)} (${closestA.toFixed(4)} MHz) and ${nodeLabel(b)} (${closestB.toFixed(4)} MHz) operate on the same frequency.`,
              recommendation: 'Move one hotspot at least 0.050 MHz away to prevent local RF desense.',
              nodes: pairNodes,
            });
          } else {
            alerts.push({
              id: `rf-adj-${a.instanceId}-${b.instanceId}`,
              severity: 'warning',
              type: 'rf_proximity',
              title: `Adjacent RF Frequency Proximity (${(minDelta * 1000).toFixed(1)} kHz)`,
              message: `${nodeLabel(a)} (${closestA.toFixed(4)} MHz) and ${nodeLabel(b)} (${closestB.toFixed(4)} MHz) are within +/-25 kHz (${minDelta.toFixed(4)} MHz apart).`,
              recommendation: 'Increase channel spacing beyond 0.025 MHz (recommended 0.050 MHz+) to avoid receiver splatter.',
              nodes: pairNodes,
            });
          }
        }
      }

      // 3. Duplicate DMR ID without unique ESSID
      const dmrA = parseDmrId(a.nodeId);
      const dmrB = parseDmrId(b.nodeId);
      if (dmrA.full && dmrB.full && dmrA.base === dmrB.base) {
        if (dmrA.full === dmrB.full) {
          alerts.push({
            id: `dmr-dup-${a.instanceId}-${b.instanceId}`,
            severity: 'critical',
            type: 'duplicate_dmr_id',
            title: `Duplicate DMR ID Without Unique ESSID (${dmrA.full})`,
            message: `${nodeLabel(a)} and ${nodeLabel(b)} both use DMR ID ${dmrA.full}. BrandMeister and DMR networks reject duplicate concurrent logins.`,
            recommendation: `Append unique 2-digit ESSIDs (e.g., ${dmrA.base}01 and ${dmrA.base}02) in MMDVMHost.`,
            nodes: pairNodes,
          });
        } else if (dmrA.essid === null || dmrB.essid === null) {
          alerts.push({
            id: `dmr-essid-${a.instanceId}-${b.instanceId}`,
            severity: 'warning',
            type: 'missing_dmr_essid',
            title: `Shared Base DMR ID Missing ESSID (${dmrA.base})`,
            message: `${nodeLabel(a)} (${dmrA.full}) and ${nodeLabel(b)} (${dmrB.full}) share base ID ${dmrA.base} while one node lacks a 2-digit ESSID suffix.`,
            recommendation: `Assign explicit 2-digit ESSIDs to every hotspot sharing base ID ${dmrA.base}.`,
            nodes: pairNodes,
          });
        }
      }

      // 4. Colliding Gateway UDP Ports
      const mapA = new Map<number, string[]>();
      for (const [label, port] of Object.entries(a.ports || {})) {
        const list = mapA.get(port) || [];
        list.push(label);
        mapA.set(port, list);
      }
      const mapB = new Map<number, string[]>();
      for (const [label, port] of Object.entries(b.ports || {})) {
        const list = mapB.get(port) || [];
        list.push(label);
        mapB.set(port, list);
      }

      const sharedPorts = [...mapA.keys()].filter((p) => mapB.has(p)).sort((x, y) => x - y);
      const sameIp = Boolean(a.ipAddress) && a.ipAddress === b.ipAddress;

      for (const portNum of sharedPorts) {
        const lblsA = (mapA.get(portNum) || []).join(', ');
        const lblsB = (mapB.get(portNum) || []).join(', ');
        if (sameIp) {
          alerts.push({
            id: `port-bind-${portNum}-${a.instanceId}-${b.instanceId}`,
            severity: 'critical',
            type: 'gateway_port_collision',
            title: `Same-Host UDP Port ${portNum} Bind Collision`,
            message: `${nodeLabel(a)} (${lblsA}) and ${nodeLabel(b)} (${lblsB}) on ${a.ipAddress} both declare UDP port ${portNum}.`,
            recommendation: `Reassign UDP port ${portNum} in one gateway config to prevent socket bind failure.`,
            nodes: pairNodes,
          });
        } else {
          alerts.push({
            id: `port-lan-${portNum}-${a.instanceId}-${b.instanceId}`,
            severity: 'warning',
            type: 'gateway_port_collision',
            title: `Colliding Gateway UDP Port ${portNum} Across LAN`,
            message: `${nodeLabel(a)} (${lblsA}) and ${nodeLabel(b)} (${lblsB}) both use UDP port ${portNum}.`,
            recommendation: 'Ensure distinct LocalPort/RptPort values if sharing NAT port-forwarding or bridge links.',
            nodes: pairNodes,
          });
        }
      }
    }
  }

  return alerts.sort((a, b) => {
    const rank = (s: string) => (s === 'critical' ? 0 : 1);
    return rank(a.severity) - rank(b.severity) || a.title.localeCompare(b.title);
  });
}

export function formatFreq(rf: RfConfig): string {
  if (rf.rxFreqMhz === null && rf.txFreqMhz === null) return 'No RF (Bridge)';
  const rx = rf.rxFreqMhz !== null ? rf.rxFreqMhz.toFixed(4) : '--';
  const tx = rf.txFreqMhz !== null ? rf.txFreqMhz.toFixed(4) : '--';
  if (rx === tx) return `${rx} MHz`;
  return `RX ${rx} / TX ${tx}`;
}

export function formatUptime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s % 60}s`;
}

export function getPeerFreshness(lastSeen: number, nowSec: number): {
  state: 'online' | 'aging' | 'stale';
  label: string;
  ageSec: number;
} {
  const ageSec = Math.max(0, Math.round(nowSec - lastSeen));
  if (ageSec <= 20) return { state: 'online', label: 'Online', ageSec };
  if (ageSec <= 45) return { state: 'aging', label: 'Aging', ageSec };
  return { state: 'stale', label: 'Expiring', ageSec };
}

export function createInitialFleet(nowSec: number): { localNode: FleetNode; peers: FleetNode[] } {
  const localNode: FleetNode = {
    schemaVersion: 1,
    instanceId: '4f2c9a68-6c1d-5b9a-9f8e-2c44a109e71b',
    nodeId: '310123401',
    callsign: 'W1AW',
    hostname: 'wpsd-shack',
    ipAddress: '192.168.1.42',
    software: 'WPSD 2026-04-12',
    rf: {
      rxFreqMhz: 438.8,
      txFreqMhz: 438.8,
      toneOrCc: 'CC 1',
    },
    activeModes: ['DMR', 'System Fusion'],
    ports: {
      'dmrgateway:DMRNetwork1.LocalPort': 62032,
      'ysfgateway:Network.LocalPort': 42000,
    },
    webUiUrl: 'http://192.168.1.42/',
    uptimeSec: 194820,
    lastSeen: nowSec,
  };

  const peers: FleetNode[] = [
    {
      instanceId: '91b4c21e-44a0-50f9-a8d2-119e3c02b604',
      nodeId: '310123402',
      callsign: 'W1AW',
      hostname: 'pistar-portable',
      ipAddress: '192.168.1.48',
      software: 'Pi-Star 4.2.1',
      rf: {
        rxFreqMhz: 439.15,
        txFreqMhz: 439.15,
        toneOrCc: 'CC 2',
      },
      activeModes: ['DMR', 'P25'],
      ports: {
        'dmrgateway:DMRNetwork1.LocalPort': 62035,
        'p25gateway:Network.LocalPort': 42020,
      },
      webUiUrl: 'http://192.168.1.48/',
      uptimeSec: 48210,
      lastSeen: nowSec - 4,
    },
    {
      instanceId: 'a2c7e09d-21b3-55a4-8c41-09a1e8f77d10',
      nodeId: '310123410',
      callsign: 'W1AW',
      hostname: 'dvswitch-bridge',
      ipAddress: '192.168.1.60',
      software: 'DVSwitch-Console 2.4',
      rf: {
        rxFreqMhz: null,
        txFreqMhz: null,
        toneOrCc: '',
      },
      activeModes: ['DMR', 'NXDN', 'AllStar'],
      ports: {
        'analog_bridge:USRP.LocalPort': 31100,
        'mmdvm_bridge:DMR.RptPort': 62038,
      },
      webUiUrl: 'http://192.168.1.60:8080/',
      uptimeSec: 612400,
      lastSeen: nowSec - 7,
    },
    {
      instanceId: '7f1190ba-c330-5a92-b78c-38d4109ea211',
      nodeId: '54321',
      callsign: 'W1AW',
      hostname: 'overwatch-core',
      ipAddress: '192.168.1.25',
      software: 'OverWatch-Radio-Console 1.9',
      rf: {
        rxFreqMhz: 446.5,
        txFreqMhz: 446.5,
        toneOrCc: 'NAC 293',
      },
      activeModes: ['P25', 'System Fusion'],
      ports: {
        'p25gateway:Network.RptPort': 32010,
        'ysfgateway:Network.RemotePort': 42012,
      },
      webUiUrl: 'http://192.168.1.25:3000/',
      uptimeSec: 1204900,
      lastSeen: nowSec - 2,
    },
    {
      instanceId: 'e54a10f7-8e92-5112-90ab-6c12f90e8411',
      nodeId: '310123405',
      callsign: 'W1AW',
      hostname: 'dockstar-uhf',
      ipAddress: '192.168.1.74',
      software: 'DockStar 3.1',
      rf: {
        rxFreqMhz: 438.425,
        txFreqMhz: 438.425,
        toneOrCc: 'CC 3',
      },
      activeModes: ['DMR', 'D-Star'],
      ports: {
        'dmrgateway:DMRNetwork1.RptPort': 62041,
      },
      webUiUrl: 'http://192.168.1.74:8088/',
      uptimeSec: 342180,
      lastSeen: nowSec - 9,
    },
    {
      instanceId: 'b89c40a1-1774-5e22-8f60-5a2d0c881920',
      nodeId: '58102',
      callsign: 'W1AW',
      hostname: 'asl-repeater',
      ipAddress: '192.168.1.82',
      software: 'AllStarLink 3.0',
      rf: {
        rxFreqMhz: 444.225,
        txFreqMhz: 449.225,
        toneOrCc: 'PL 100.0',
      },
      activeModes: ['AllStar'],
      ports: {
        'iax2:General.LocalPort': 4569,
      },
      webUiUrl: 'http://192.168.1.82/supermon2/',
      uptimeSec: 890120,
      lastSeen: nowSec - 12,
    },
  ];

  return { localNode, peers };
}

export function buildFleetState(localNode: FleetNode, peers: FleetNode[], nowSec: number): FleetState {
  const activePeers = peers
    .filter((p) => nowSec - p.lastSeen <= PEER_EXPIRY_SEC)
    .sort((a, b) => a.callsign.localeCompare(b.callsign) || a.hostname.localeCompare(b.hostname));

  return {
    schemaVersion: 1,
    status: 'ok',
    generatedAt: Number(nowSec.toFixed(3)),
    multicastGroup: MULTICAST_GROUP,
    udpPort: UDP_PORT,
    beaconIntervalSec: BEACON_INTERVAL_SEC,
    peerExpirySec: PEER_EXPIRY_SEC,
    localNode: { ...localNode, lastSeen: Number(nowSec.toFixed(3)) },
    peers: activePeers,
    alerts: detectConflicts(localNode, activePeers),
  };
}
