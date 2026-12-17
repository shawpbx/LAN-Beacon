import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  ExternalLink,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  FleetNode,
  FleetState,
  formatFreq,
  formatUptime,
  getPeerFreshness,
} from '../lib/fleetEngine';

interface LivePreviewViewProps {
  fleetState: FleetState;
  nowSec: number;
  pollCountdown: number;
  beaconCountdown: number;
  onManualRefresh: () => void;
  onUpdateLocalNode: (patch: Partial<FleetNode>) => void;
  onInjectScenario: (
    scenario: 'rf_proximity' | 'same_freq_cc' | 'dup_dmr_id' | 'port_collision' | 'expire_oldest'
  ) => void;
  onAddCustomPeer: (peer: FleetNode) => void;
  onRemovePeer: (instanceId: string) => void;
  onResetFleet: () => void;
}

const ALL_MODES = ['DMR', 'System Fusion', 'P25', 'NXDN', 'D-Star'];

export const LivePreviewView: React.FC<LivePreviewViewProps> = ({
  fleetState,
  nowSec,
  pollCountdown,
  beaconCountdown,
  onManualRefresh,
  onUpdateLocalNode,
  onInjectScenario,
  onAddCustomPeer,
  onRemovePeer,
  onResetFleet,
}) => {
  const [filterText, setFilterText] = useState('');
  const [showRawJson, setShowRawJson] = useState(false);
  const [showLocalEditor, setShowLocalEditor] = useState(false);
  const [showAddPeer, setShowAddPeer] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  // Add peer form state
  const [newCallsign, setNewCallsign] = useState('K2ABC');
  const [newHostname, setNewHostname] = useState('wpsd-garage');
  const [newIp, setNewIp] = useState('192.168.1.91');
  const [newSoftware, setNewSoftware] = useState('WPSD 2026-04-12');
  const [newNodeId, setNewNodeId] = useState('310123409');
  const [newRxMhz, setNewRxMhz] = useState('438.9500');
  const [newTone, setNewTone] = useState('CC 1');
  const [newPort, setNewPort] = useState('62044');

  const filteredPeers = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return fleetState.peers;
    return fleetState.peers.filter((p) => {
      const hay = [
        p.callsign,
        p.hostname,
        p.ipAddress,
        p.software,
        p.nodeId,
        p.activeModes.join(' '),
        p.rf.toneOrCc,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [fleetState.peers, filterText]);

  const rawJsonText = useMemo(() => JSON.stringify(fleetState, null, 2), [fleetState]);

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(rawJsonText);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const handleToggleMode = (mode: string) => {
    const current = fleetState.localNode.activeModes;
    const next = current.includes(mode)
      ? current.filter((m) => m !== mode)
      : [...current, mode];
    onUpdateLocalNode({ activeModes: next });
  };

  const handleSubmitPeer = (e: React.FormEvent) => {
    e.preventDefault();
    const rxVal = parseFloat(newRxMhz);
    const portVal = parseInt(newPort, 10);
    const peer: FleetNode = {
      instanceId: crypto.randomUUID ? crypto.randomUUID() : `peer-${Date.now()}`,
      nodeId: newNodeId.trim(),
      callsign: (newCallsign.trim() || 'N0CALL').toUpperCase(),
      hostname: newHostname.trim() || 'lan-node',
      ipAddress: newIp.trim() || '192.168.1.99',
      software: newSoftware.trim() || 'Pi-Star 4.2.1',
      rf: {
        rxFreqMhz: Number.isFinite(rxVal) && rxVal > 1 ? rxVal : null,
        txFreqMhz: Number.isFinite(rxVal) && rxVal > 1 ? rxVal : null,
        toneOrCc: newTone.trim(),
      },
      activeModes: ['DMR'],
      ports: Number.isFinite(portVal) && portVal > 0 ? { 'dmrgateway:DMRNetwork1.LocalPort': portVal } : {},
      webUiUrl: `http://${newIp.trim() || '192.168.1.99'}/`,
      uptimeSec: 120,
      lastSeen: nowSec,
    };
    onAddCustomPeer(peer);
    setShowAddPeer(false);
  };

  const local = fleetState.localNode;
  const criticalCount = fleetState.alerts.filter((a) => a.severity === 'critical').length;
  const warningCount = fleetState.alerts.filter((a) => a.severity === 'warning').length;

  return (
    <div className="space-y-6">
      {/* Simulator Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#233042] pb-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E6EDF3]">
            Drop-In Dashboard Live Preview
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#8B9BB0] font-mono tabular-nums">
            <span>/var/www/dashboard/fleet.php</span>
            <span aria-hidden="true">·</span>
            <span>UDP 239.255.42.99:49888</span>
            <span aria-hidden="true">·</span>
            <span>Next beacon {beaconCountdown}s</span>
            <span aria-hidden="true">·</span>
            <span>AJAX poll {pollCountdown}s</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowLocalEditor((v) => !v);
              setShowAddPeer(false);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showLocalEditor
                ? 'border-sky-500/60 bg-sky-500/15 text-sky-200'
                : 'border-[#233042] bg-[#121A24] text-[#D0DAE5] hover:border-[#364B65] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Edit Local Config
          </button>

          <button
            type="button"
            onClick={() => {
              setShowAddPeer((v) => !v);
              setShowLocalEditor(false);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showAddPeer
                ? 'border-sky-500/60 bg-sky-500/15 text-sky-200'
                : 'border-[#233042] bg-[#121A24] text-[#D0DAE5] hover:border-[#364B65] hover:text-white'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Peer
          </button>

          <button
            type="button"
            onClick={() => setShowRawJson((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showRawJson
                ? 'border-sky-500/60 bg-sky-500/15 text-sky-200'
                : 'border-[#233042] bg-[#121A24] text-[#D0DAE5] hover:border-[#364B65] hover:text-white'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            {showRawJson ? 'Hide ?json=1' : 'Inspect ?json=1'}
          </button>

          <button
            type="button"
            onClick={onManualRefresh}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#233042] bg-[#121A24] px-3 py-2 text-xs font-medium text-[#D0DAE5] transition-colors hover:border-[#364B65] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Poll Now
          </button>

          <button
            type="button"
            onClick={onResetFleet}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#233042] bg-[#121A24] px-3 py-2 text-xs font-medium text-[#8B9BB0] transition-colors hover:border-[#364B65] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Collision Injection Strip */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[#8B9BB0] mr-1">Test conflict rules:</span>
        <button
          type="button"
          onClick={() => onInjectScenario('same_freq_cc')}
          className="rounded-md border border-[#233042] bg-[#121A24] px-3 py-1.5 text-xs font-medium text-[#D0DAE5] hover:border-red-500/50 hover:text-red-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Same Freq + CC
        </button>
        <button
          type="button"
          onClick={() => onInjectScenario('rf_proximity')}
          className="rounded-md border border-[#233042] bg-[#121A24] px-3 py-1.5 text-xs font-medium text-[#D0DAE5] hover:border-amber-500/50 hover:text-amber-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          RF Proximity (15 kHz)
        </button>
        <button
          type="button"
          onClick={() => onInjectScenario('dup_dmr_id')}
          className="rounded-md border border-[#233042] bg-[#121A24] px-3 py-1.5 text-xs font-medium text-[#D0DAE5] hover:border-red-500/50 hover:text-red-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Duplicate DMR ID
        </button>
        <button
          type="button"
          onClick={() => onInjectScenario('port_collision')}
          className="rounded-md border border-[#233042] bg-[#121A24] px-3 py-1.5 text-xs font-medium text-[#D0DAE5] hover:border-amber-500/50 hover:text-amber-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Gateway Port Collision
        </button>
        <button
          type="button"
          onClick={() => onInjectScenario('expire_oldest')}
          className="rounded-md border border-[#233042] bg-[#121A24] px-3 py-1.5 text-xs font-medium text-[#D0DAE5] hover:border-[#364B65] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Age Oldest Peer (52s)
        </button>
      </div>

      {/* Inline Local Hotspot Config Editor */}
      {showLocalEditor && (
        <div className="rounded-lg border border-[#233042] bg-[#111822] p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#E6EDF3]">
                Simulated /etc/mmdvmhost &amp; Release Configuration
              </h2>
              <p className="text-xs text-[#8B9BB0]">
                Changes immediately update the local beacon frame and re-run conflict detection.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowLocalEditor(false)}
              className="text-xs text-[#8B9BB0] hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
            <label className="block">
              <span className="text-xs text-[#8B9BB0]">Callsign</span>
              <input
                type="text"
                value={local.callsign}
                onChange={(e) => onUpdateLocalNode({ callsign: e.target.value.toUpperCase() })}
                className="mt-1 w-full rounded-md border border-[#233042] bg-[#0B1117] px-3 py-1.5 font-mono text-xs text-[#E6EDF3] focus:border-sky-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#8B9BB0]">DMR / Node ID</span>
              <input
                type="text"
                value={local.nodeId}
                onChange={(e) => onUpdateLocalNode({ nodeId: e.target.value })}
                className="mt-1 w-full rounded-md border border-[#233042] bg-[#0B1117] px-3 py-1.5 font-mono text-xs text-[#E6EDF3] focus:border-sky-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#8B9BB0]">RX Freq (MHz)</span>
              <input
                type="number"
                step="0.005"
                value={local.rf.rxFreqMhz ?? ''}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  onUpdateLocalNode({
                    rf: { ...local.rf, rxFreqMhz: Number.isFinite(v) ? v : null },
                  });
                }}
                className="mt-1 w-full rounded-md border border-[#233042] bg-[#0B1117] px-3 py-1.5 font-mono text-xs text-[#E6EDF3] focus:border-sky-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#8B9BB0]">TX Freq (MHz)</span>
              <input
                type="number"
                step="0.005"
                value={local.rf.txFreqMhz ?? ''}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  onUpdateLocalNode({
                    rf: { ...local.rf, txFreqMhz: Number.isFinite(v) ? v : null },
                  });
                }}
                className="mt-1 w-full rounded-md border border-[#233042] bg-[#0B1117] px-3 py-1.5 font-mono text-xs text-[#E6EDF3] focus:border-sky-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#8B9BB0]">Color Code / NAC</span>
              <input
                type="text"
                value={local.rf.toneOrCc}
                onChange={(e) =>
                  onUpdateLocalNode({ rf: { ...local.rf, toneOrCc: e.target.value } })
                }
                className="mt-1 w-full rounded-md border border-[#233042] bg-[#0B1117] px-3 py-1.5 font-mono text-xs text-[#E6EDF3] focus:border-sky-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#8B9BB0]">Hotspot OS</span>
              <select
                value={local.software}
                onChange={(e) => onUpdateLocalNode({ software: e.target.value })}
                className="mt-1 w-full rounded-md border border-[#233042] bg-[#0B1117] px-3 py-1.5 text-xs text-[#E6EDF3] focus:border-sky-500 focus:outline-none"
              >
                <option value="WPSD 2026-04-12">WPSD 2026-04-12</option>
                <option value="Pi-Star 4.2.1">Pi-Star 4.2.1</option>
                <option value="Pi-Star 4.1.8">Pi-Star 4.1.8</option>
              </select>
            </label>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#8B9BB0] mr-1">Enabled Modes:</span>
            {ALL_MODES.map((mode) => {
              const active = local.activeModes.includes(mode);
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => handleToggleMode(mode)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'border-sky-500/60 bg-sky-500/15 text-sky-200'
                      : 'border-[#233042] bg-[#0B1117] text-[#8B9BB0] hover:text-white'
                  }`}
                >
                  {mode}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Inline Add Custom Peer Form */}
      {showAddPeer && (
        <form
          onSubmit={handleSubmitPeer}
          className="rounded-lg border border-[#233042] bg-[#111822] p-5"
        >
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#E6EDF3]">Inject Custom LAN Peer Beacon</h2>
            <button
              type="button"
              onClick={() => setShowAddPeer(false)}
              className="text-xs text-[#8B9BB0] hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="text-xs text-[#8B9BB0]">Callsign</span>
              <input
                type="text"
                required
                value={newCallsign}
                onChange={(e) => setNewCallsign(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#233042] bg-[#0B1117] px-3 py-1.5 font-mono text-xs text-[#E6EDF3]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#8B9BB0]">Hostname</span>
              <input
                type="text"
                required
                value={newHostname}
                onChange={(e) => setNewHostname(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#233042] bg-[#0B1117] px-3 py-1.5 font-mono text-xs text-[#E6EDF3]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#8B9BB0]">LAN IP Address</span>
              <input
                type="text"
                required
                value={newIp}
                onChange={(e) => setNewIp(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#233042] bg-[#0B1117] px-3 py-1.5 font-mono text-xs text-[#E6EDF3]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#8B9BB0]">Software Platform</span>
              <select
                value={newSoftware}
                onChange={(e) => setNewSoftware(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#233042] bg-[#0B1117] px-3 py-1.5 text-xs text-[#E6EDF3]"
              >
                <option value="WPSD 2026-04-12">WPSD 2026-04-12</option>
                <option value="Pi-Star 4.2.1">Pi-Star 4.2.1</option>
                <option value="DVSwitch-Console 2.4">DVSwitch-Console 2.4</option>
                <option value="OverWatch-Radio-Console 1.9">OverWatch-Radio-Console 1.9</option>
                <option value="DockStar 3.1">DockStar 3.1</option>
                <option value="AllStarLink 3.0">AllStarLink 3.0</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-[#8B9BB0]">DMR / Node ID</span>
              <input
                type="text"
                value={newNodeId}
                onChange={(e) => setNewNodeId(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#233042] bg-[#0B1117] px-3 py-1.5 font-mono text-xs text-[#E6EDF3]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#8B9BB0]">Frequency (MHz, blank for bridge)</span>
              <input
                type="text"
                value={newRxMhz}
                onChange={(e) => setNewRxMhz(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#233042] bg-[#0B1117] px-3 py-1.5 font-mono text-xs text-[#E6EDF3]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#8B9BB0]">Color Code / NAC</span>
              <input
                type="text"
                value={newTone}
                onChange={(e) => setNewTone(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#233042] bg-[#0B1117] px-3 py-1.5 font-mono text-xs text-[#E6EDF3]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#8B9BB0]">Gateway UDP Port</span>
              <input
                type="number"
                value={newPort}
                onChange={(e) => setNewPort(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#233042] bg-[#0B1117] px-3 py-1.5 font-mono text-xs text-[#E6EDF3]"
              />
            </label>
          </div>
          <div className="mt-4 flex justify-end">
            <button
              type="submit"
              className="rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 transition-colors cursor-pointer"
            >
              Broadcast Peer Beacon
            </button>
          </div>
        </form>
      )}

      {/* Optional ?json=1 Inspector Drawer */}
      {showRawJson && (
        <div className="rounded-lg border border-[#233042] bg-[#0E151E] overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#233042] px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-mono text-[#8B9BB0]">
              <span className="font-semibold text-[#E6EDF3]">GET /fleet.php?json=1</span>
              <span aria-hidden="true">·</span>
              <span>/tmp/fleet_peers.json</span>
              <span aria-hidden="true">·</span>
              <span>{new Blob([rawJsonText]).size} bytes</span>
            </div>
            <button
              type="button"
              onClick={handleCopyJson}
              className="inline-flex items-center gap-1.5 rounded border border-[#233042] bg-[#121A24] px-2.5 py-1 text-xs text-[#D0DAE5] hover:border-[#364B65] cursor-pointer"
            >
              {copiedJson ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedJson ? 'Copied' : 'Copy JSON'}
            </button>
          </div>
          <pre className="max-h-80 overflow-auto p-4 font-mono text-xs leading-relaxed text-[#CBD5E1]">
            {rawJsonText}
          </pre>
        </div>
      )}

      {/* ===================================================================== */}
      {/* Simulated fleet.php Viewport                                          */}
      {/* ===================================================================== */}
      <div className="space-y-5">
        {/* 1. Collision Alert Banner */}
        <section aria-label="Fleet Collision Alerts" className="space-y-2.5">
          {fleetState.alerts.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.07] px-4 py-3">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <span className="font-mono text-xs font-semibold text-emerald-300">NOMINAL</span>
                <span className="text-sm font-medium text-[#E6EDF3]">
                  No RF frequency, Color Code/NAC, DMR ID, or gateway UDP port collisions detected
                </span>
              </div>
              <span className="font-mono text-xs text-[#8B9BB0] tabular-nums">
                {fleetState.peers.length + 1} active fleet nodes checked
              </span>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs text-[#8B9BB0]">
                <span className="font-medium text-[#E6EDF3]">
                  Active Fleet Alerts ({criticalCount} critical, {warningCount} warning)
                </span>
                <span className="font-mono tabular-nums">Auto-evaluated on beacon receive</span>
              </div>
              {fleetState.alerts.map((alert) => {
                const isCrit = alert.severity === 'critical';
                return (
                  <div
                    key={alert.id}
                    className={`rounded-lg border px-4 py-3.5 ${
                      isCrit
                        ? 'border-red-500/45 bg-red-500/[0.11]'
                        : 'border-amber-500/45 bg-amber-500/[0.09]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <AlertTriangle
                        className={`h-4 w-4 shrink-0 ${
                          isCrit ? 'text-red-400' : 'text-amber-400'
                        }`}
                      />
                      <span
                        className={`font-mono text-xs font-semibold tracking-wide ${
                          isCrit ? 'text-red-300' : 'text-amber-300'
                        }`}
                      >
                        {isCrit ? 'CRITICAL COLLISION' : 'WARNING'}
                      </span>
                      <span className="text-sm font-semibold text-[#E6EDF3]">{alert.title}</span>
                    </div>
                    <p className="mt-1.5 text-sm text-[#D0DAE5]">{alert.message}</p>
                    <p className="mt-1 text-xs text-[#94A3B8]">Action: {alert.recommendation}</p>
                  </div>
                );
              })}
            </>
          )}
        </section>

        {/* 2. "This Hotspot" Summary Card */}
        <section className="rounded-lg border border-[#233042] bg-[#111822] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#233042] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#E6EDF3]">This Hotspot</h2>
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[#8B9BB0] tabular-nums">
              <span>{local.hostname}</span>
              <span aria-hidden="true">·</span>
              <span>{local.ipAddress}</span>
              <span aria-hidden="true">·</span>
              <span>Up {formatUptime(local.uptimeSec)}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 divide-y divide-[#233042] sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0 lg:divide-x">
            <div className="px-5 py-4">
              <div className="text-xs text-[#8B9BB0]">Callsign</div>
              <div className="mt-1 font-mono text-base font-semibold text-[#E6EDF3]">
                {local.callsign}
              </div>
              <div className="mt-0.5 font-mono text-xs text-[#8B9BB0]">{local.hostname}</div>
            </div>

            <div className="px-5 py-4">
              <div className="text-xs text-[#8B9BB0]">DMR / Node ID</div>
              <div className="mt-1 font-mono text-base font-semibold text-[#E6EDF3] tabular-nums">
                {local.nodeId || 'Unset'}
              </div>
              <div className="mt-0.5 font-mono text-xs text-[#8B9BB0] tabular-nums">
                {local.ipAddress}
              </div>
            </div>

            <div className="px-5 py-4">
              <div className="text-xs text-[#8B9BB0]">RX / TX Frequency</div>
              <div className="mt-1 font-mono text-base font-semibold text-[#E6EDF3] tabular-nums">
                {local.rf.rxFreqMhz !== null ? `${local.rf.rxFreqMhz.toFixed(4)} MHz` : 'Unset'}
              </div>
              <div className="mt-0.5 font-mono text-xs text-[#8B9BB0] tabular-nums">
                TX {local.rf.txFreqMhz !== null ? `${local.rf.txFreqMhz.toFixed(4)} MHz` : '--'}
              </div>
            </div>

            <div className="px-5 py-4">
              <div className="text-xs text-[#8B9BB0]">Color Code / Tone</div>
              <div className="mt-1 font-mono text-base font-semibold text-[#E6EDF3]">
                {local.rf.toneOrCc || 'N/A'}
              </div>
              <div className="mt-0.5 text-xs text-[#8B9BB0]">MMDVM RF</div>
            </div>

            <div className="px-5 py-4">
              <div className="text-xs text-[#8B9BB0]">Active Modes</div>
              <div className="mt-1 text-sm font-semibold text-[#E6EDF3]">
                {local.activeModes.length > 0 ? local.activeModes.join(' · ') : 'None'}
              </div>
              <div className="mt-0.5 text-xs text-[#8B9BB0]">/etc/mmdvmhost</div>
            </div>

            <div className="px-5 py-4">
              <div className="text-xs text-[#8B9BB0]">OS / Software</div>
              <div className="mt-1 text-sm font-semibold text-[#E6EDF3]">{local.software}</div>
              <div className="mt-0.5 font-mono text-xs text-[#8B9BB0] tabular-nums">
                Up {formatUptime(local.uptimeSec)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#233042] bg-[#0E151E] px-5 py-2.5 text-xs text-[#8B9BB0]">
            <div>
              <span className="font-medium text-[#D0DAE5]">Gateway UDP Ports: </span>
              <span className="font-mono tabular-nums">
                {Object.entries(local.ports)
                  .map(([k, v]) => `${k}=${v}`)
                  .join(' · ') || 'None'}
              </span>
            </div>
            <div className="font-mono tabular-nums">Instance {local.instanceId.slice(0, 13)}...</div>
          </div>
        </section>

        {/* 3. "Discovered Network Nodes" Table */}
        <section className="rounded-lg border border-[#233042] bg-[#111822] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#233042] px-5 py-3.5">
            <div>
              <h2 className="text-sm font-semibold text-[#E6EDF3]">Discovered Network Nodes</h2>
              <div className="mt-0.5 font-mono text-xs text-[#8B9BB0] tabular-nums">
                {filteredPeers.length} of {fleetState.peers.length} LAN peers active · 60s expiry window
              </div>
            </div>
            <input
              type="search"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter callsign, software, IP, mode..."
              aria-label="Filter discovered network nodes"
              className="w-full sm:w-64 rounded-md border border-[#233042] bg-[#0B1117] px-3 py-1.5 text-xs text-[#E6EDF3] placeholder:text-[#64748B] focus:border-sky-500 focus:outline-none"
            />
          </div>

          {filteredPeers.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-[#E6EDF3]">
                {fleetState.peers.length === 0
                  ? 'No remote fleet nodes discovered yet'
                  : `No peers match "${filterText}"`}
              </p>
              <p className="mt-1 text-xs text-[#8B9BB0]">
                Listening on UDP 239.255.42.99:49888 and 255.255.255.255:49888 for Pi-Star, WPSD,
                AllStarLink, DVSwitch, OverWatch, and DockStar nodes.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#233042] bg-[#0E151E] text-xs font-medium text-[#8B9BB0]">
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Callsign / Host</th>
                    <th className="px-4 py-2.5">Software</th>
                    <th className="px-4 py-2.5">Node / DMR ID</th>
                    <th className="px-4 py-2.5">RF Frequency</th>
                    <th className="px-4 py-2.5">CC / NAC</th>
                    <th className="px-4 py-2.5">Active Modes</th>
                    <th className="px-4 py-2.5 text-right">Last Seen</th>
                    <th className="px-4 py-2.5 text-right">Web UI</th>
                    <th className="px-3 py-2.5 text-right">
                      <span className="sr-only">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1B2635] text-sm">
                  {filteredPeers.map((peer) => {
                    const fresh = getPeerFreshness(peer.lastSeen, nowSec);
                    const dotColor =
                      fresh.state === 'online'
                        ? 'bg-emerald-500'
                        : fresh.state === 'aging'
                          ? 'bg-amber-500'
                          : 'bg-red-500';
                    return (
                      <tr
                        key={peer.instanceId}
                        className="transition-colors hover:bg-sky-500/[0.04]"
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-2 text-xs text-[#D0DAE5]">
                            <span
                              className={`h-2 w-2 rounded-full ${dotColor}`}
                              aria-hidden="true"
                            />
                            <span>{fresh.label}</span>
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-mono text-sm font-semibold text-[#E6EDF3]">
                            {peer.callsign}
                          </div>
                          <div className="font-mono text-xs text-[#8B9BB0] tabular-nums">
                            {peer.hostname} · {peer.ipAddress}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-[#D0DAE5] whitespace-nowrap">
                          {peer.software}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-[#D0DAE5] tabular-nums whitespace-nowrap">
                          {peer.nodeId || '--'}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-[#E6EDF3] tabular-nums whitespace-nowrap">
                          {formatFreq(peer.rf)}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-[#D0DAE5] whitespace-nowrap">
                          {peer.rf.toneOrCc || '--'}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#D0DAE5]">
                          {peer.activeModes.length > 0 ? peer.activeModes.join(' · ') : '--'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-[#8B9BB0] tabular-nums whitespace-nowrap">
                          {fresh.ageSec}s ago
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <a
                            href={peer.webUiUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 hover:underline"
                          >
                            Open
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </td>
                        <td className="px-3 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => onRemovePeer(peer.instanceId)}
                            title={`Remove simulated peer ${peer.hostname}`}
                            className="rounded p-1.5 text-[#64748B] hover:bg-[#1A2535] hover:text-red-300 transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
