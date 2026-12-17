import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  BEACON_INTERVAL_SEC,
  buildFleetState,
  createInitialFleet,
  FleetNode,
} from './lib/fleetEngine';
import { buildTarArchive, triggerDownload } from './lib/tarBuilder';
import { PACKAGE_FILES } from './data/packageFiles';
import { LivePreviewView } from './components/LivePreviewView';
import { ConflictLabView } from './components/ConflictLabView';
import { PackageFilesView } from './components/PackageFilesView';
import { InstallGuideView } from './components/InstallGuideView';

type ActiveTab = 'preview' | 'conflicts' | 'files' | 'install';

const POLL_INTERVAL_SEC = 5;

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('preview');
  const [nowSec, setNowSec] = useState<number>(() => Math.floor(Date.now() / 1000));
  const [pollCountdown, setPollCountdown] = useState<number>(POLL_INTERVAL_SEC);
  const [beaconCountdown, setBeaconCountdown] = useState<number>(BEACON_INTERVAL_SEC);

  const [fleetData, setFleetData] = useState(() =>
    createInitialFleet(Math.floor(Date.now() / 1000))
  );

  // Live 1-second tick driving realistic 10s beacon heartbeats, 5s AJAX poll countdown, and 60s expiry
  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = Math.floor(Date.now() / 1000);
      setNowSec(current);

      setPollCountdown((prev) => (prev <= 1 ? POLL_INTERVAL_SEC : prev - 1));
      setBeaconCountdown((prev) => {
        if (prev <= 1) {
          // Refresh healthy peers' heartbeats on 10s interval (skipping deliberately aged peers > 35s)
          setFleetData((state) => ({
            localNode: {
              ...state.localNode,
              uptimeSec: state.localNode.uptimeSec + BEACON_INTERVAL_SEC,
              lastSeen: current,
            },
            peers: state.peers
              .filter((p) => current - p.lastSeen <= 60)
              .map((p) => {
                const age = current - p.lastSeen;
                if (age > 35) return p; // Let artificially aged peer continue toward 60s expiry
                return {
                  ...p,
                  uptimeSec: p.uptimeSec + BEACON_INTERVAL_SEC,
                  lastSeen: current - Math.floor(Math.random() * 3),
                };
              }),
          }));
          return BEACON_INTERVAL_SEC;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  const fleetState = useMemo(
    () => buildFleetState(fleetData.localNode, fleetData.peers, nowSec),
    [fleetData, nowSec]
  );

  const handleManualRefresh = useCallback(() => {
    const current = Math.floor(Date.now() / 1000);
    setNowSec(current);
    setPollCountdown(POLL_INTERVAL_SEC);
  }, []);

  const handleUpdateLocalNode = useCallback((patch: Partial<FleetNode>) => {
    setFleetData((prev) => ({
      ...prev,
      localNode: { ...prev.localNode, ...patch },
    }));
  }, []);

  const handleAddCustomPeer = useCallback((peer: FleetNode) => {
    setFleetData((prev) => ({
      ...prev,
      peers: [...prev.peers, peer],
    }));
  }, []);

  const handleRemovePeer = useCallback((instanceId: string) => {
    setFleetData((prev) => ({
      ...prev,
      peers: prev.peers.filter((p) => p.instanceId !== instanceId),
    }));
  }, []);

  const handleResetFleet = useCallback(() => {
    const current = Math.floor(Date.now() / 1000);
    setNowSec(current);
    setFleetData(createInitialFleet(current));
    setPollCountdown(POLL_INTERVAL_SEC);
    setBeaconCountdown(BEACON_INTERVAL_SEC);
  }, []);

  const handleInjectScenario = useCallback(
    (scenario: 'rf_proximity' | 'same_freq_cc' | 'dup_dmr_id' | 'port_collision' | 'expire_oldest') => {
      const current = Math.floor(Date.now() / 1000);
      setNowSec(current);

      if (scenario === 'expire_oldest') {
        setFleetData((prev) => {
          if (prev.peers.length === 0) return prev;
          const sorted = [...prev.peers].sort((a, b) => a.lastSeen - b.lastSeen);
          const targetId = sorted[0].instanceId;
          return {
            ...prev,
            peers: prev.peers.map((p) =>
              p.instanceId === targetId ? { ...p, lastSeen: current - 52 } : p
            ),
          };
        });
        return;
      }

      const local = fleetData.localNode;
      const baseFreq = local.rf.rxFreqMhz ?? 438.8;
      const idSuffix = String(Math.floor(100 + Math.random() * 899));

      let injected: FleetNode;
      if (scenario === 'same_freq_cc') {
        injected = {
          instanceId: `sim-cc-${Date.now()}`,
          nodeId: '310123488',
          callsign: 'W1AW',
          hostname: `pistar-cochan-${idSuffix}`,
          ipAddress: '192.168.1.114',
          software: 'Pi-Star 4.2.1',
          rf: {
            rxFreqMhz: baseFreq,
            txFreqMhz: baseFreq,
            toneOrCc: local.rf.toneOrCc || 'CC 1',
          },
          activeModes: ['DMR'],
          ports: { 'dmrgateway:DMRNetwork1.LocalPort': 62088 },
          webUiUrl: 'http://192.168.1.114/',
          uptimeSec: 1840,
          lastSeen: current,
        };
      } else if (scenario === 'rf_proximity') {
        const adjFreq = Number((baseFreq + 0.015).toFixed(4));
        injected = {
          instanceId: `sim-adj-${Date.now()}`,
          nodeId: '310123477',
          callsign: 'W1AW',
          hostname: `wpsd-desk-${idSuffix}`,
          ipAddress: '192.168.1.118',
          software: 'WPSD 2026-04-12',
          rf: {
            rxFreqMhz: adjFreq,
            txFreqMhz: adjFreq,
            toneOrCc: 'CC 5',
          },
          activeModes: ['DMR', 'System Fusion'],
          ports: { 'ysfgateway:Network.LocalPort': 42077 },
          webUiUrl: 'http://192.168.1.118/',
          uptimeSec: 9420,
          lastSeen: current,
        };
      } else if (scenario === 'dup_dmr_id') {
        injected = {
          instanceId: `sim-dmr-${Date.now()}`,
          nodeId: local.nodeId || '310123401',
          callsign: local.callsign,
          hostname: `wpsd-travel-${idSuffix}`,
          ipAddress: '192.168.1.122',
          software: 'WPSD 2026-04-12',
          rf: {
            rxFreqMhz: 439.525,
            txFreqMhz: 439.525,
            toneOrCc: 'CC 4',
          },
          activeModes: ['DMR'],
          ports: { 'dmrgateway:DMRNetwork1.LocalPort': 62091 },
          webUiUrl: 'http://192.168.1.122/',
          uptimeSec: 630,
          lastSeen: current,
        };
      } else {
        const localPorts = Object.values(local.ports);
        const collidingPort = localPorts[0] ?? 62032;
        injected = {
          instanceId: `sim-port-${Date.now()}`,
          nodeId: '310123466',
          callsign: 'W1AW',
          hostname: `dvswitch-gw-${idSuffix}`,
          ipAddress: '192.168.1.126',
          software: 'DVSwitch-Console 2.4',
          rf: {
            rxFreqMhz: null,
            txFreqMhz: null,
            toneOrCc: '',
          },
          activeModes: ['DMR'],
          ports: { 'dmrgateway:DMRNetwork1.LocalPort': collidingPort },
          webUiUrl: 'http://192.168.1.126:8080/',
          uptimeSec: 15210,
          lastSeen: current,
        };
      }

      setFleetData((prev) => ({
        ...prev,
        peers: [...prev.peers, injected],
      }));
    },
    [fleetData.localNode]
  );

  const handleDownloadBundle = useCallback(() => {
    const tarBlob = buildTarArchive(
      PACKAGE_FILES.map((file) => ({
        name: file.filename,
        content: file.content,
        mode: file.mode,
      }))
    );
    triggerDownload(tarBlob, 'pistar-wpsd-lan-beacon.tar');
  }, []);

  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'preview', label: 'Live Preview' },
    { id: 'conflicts', label: 'Conflict Lab' },
    { id: 'files', label: 'Package Files' },
    { id: 'install', label: 'Install Guide' },
  ];

  return (
    <div className="min-h-screen bg-[#0B1117] text-[#E6EDF3] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-[#233042] bg-[#0B1117]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-6 py-3.5">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('preview')}
            className="text-base font-bold tracking-tight text-[#E6EDF3] whitespace-nowrap shrink-0 cursor-pointer"
          >
            LAN Beacon
          </button>

          {/* Zone 2: 4 clean single-line text navigation links */}
          <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'text-[#E6EDF3]'
                      : 'text-[#8B9BB0] hover:text-[#E6EDF3]'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute inset-x-0 -bottom-[15px] h-[2px] bg-sky-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary CTA action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleDownloadBundle}
              className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Download Bundle
            </button>
          </div>
        </div>

        {/* Mobile navigation row */}
        <nav
          className="flex md:hidden items-center gap-5 overflow-x-auto border-t border-[#1B2635] px-6 py-2.5"
          aria-label="Mobile navigation"
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive ? 'text-sky-400' : 'text-[#8B9BB0]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Workspace Viewport */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-6 py-7">
        {activeTab === 'preview' && (
          <LivePreviewView
            fleetState={fleetState}
            nowSec={nowSec}
            pollCountdown={pollCountdown}
            beaconCountdown={beaconCountdown}
            onManualRefresh={handleManualRefresh}
            onUpdateLocalNode={handleUpdateLocalNode}
            onInjectScenario={handleInjectScenario}
            onAddCustomPeer={handleAddCustomPeer}
            onRemovePeer={handleRemovePeer}
            onResetFleet={handleResetFleet}
          />
        )}

        {activeTab === 'conflicts' && <ConflictLabView fleetState={fleetState} />}

        {activeTab === 'files' && <PackageFilesView />}

        {activeTab === 'install' && <InstallGuideView onDownloadBundle={handleDownloadBundle} />}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#1B2635] py-4 px-6">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 text-xs text-[#64748B]">
          <span>
            Pi-Star &amp; WPSD Zero-Dependency UDP Fleet Beacon · Multicast 239.255.42.99:49888 ·
            Broadcast 255.255.255.255:49888
          </span>
          <span>
            Interoperable with DVSwitch-Console · OverWatch-Radio-Console · DockStar · AllStarLink
          </span>
        </div>
      </footer>
    </div>
  );
}
