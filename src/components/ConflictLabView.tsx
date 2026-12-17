import React, { useMemo } from 'react';
import {
  BROADCAST_ADDR,
  FleetNode,
  FleetState,
  MULTICAST_GROUP,
  parseDmrId,
  RF_CONFLICT_TOLERANCE_MHZ,
  UDP_PORT,
} from '../lib/fleetEngine';

interface ConflictLabViewProps {
  fleetState: FleetState;
}

export const ConflictLabView: React.FC<ConflictLabViewProps> = ({ fleetState }) => {
  const allNodes: (FleetNode & { isLocal: boolean })[] = useMemo(
    () => [
      { ...fleetState.localNode, isLocal: true },
      ...fleetState.peers.map((p) => ({ ...p, isLocal: false })),
    ],
    [fleetState]
  );

  // UHF 70cm band nodes (420 - 450 MHz) for interactive spectrum ruler
  const uhfNodes = useMemo(
    () =>
      allNodes
        .filter((n) => n.rf.rxFreqMhz !== null && n.rf.rxFreqMhz >= 420 && n.rf.rxFreqMhz <= 455)
        .sort((a, b) => (a.rf.rxFreqMhz || 0) - (b.rf.rxFreqMhz || 0)),
    [allNodes]
  );

  const spectrumBounds = useMemo(() => {
    if (uhfNodes.length === 0) return { min: 438.0, max: 447.0 };
    const freqs = uhfNodes.map((n) => n.rf.rxFreqMhz || 438.8);
    const minF = Math.min(...freqs) - 0.5;
    const maxF = Math.max(...freqs) + 0.5;
    return { min: minF, max: Math.max(maxF, minF + 1.0) };
  }, [uhfNodes]);

  // Port ownership table
  const portRows = useMemo(() => {
    const portMap = new Map<
      number,
      Array<{ node: FleetNode & { isLocal: boolean }; label: string }>
    >();
    for (const node of allNodes) {
      for (const [label, port] of Object.entries(node.ports || {})) {
        const list = portMap.get(port) || [];
        list.push({ node, label });
        portMap.set(port, list);
      }
    }
    return [...portMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([port, owners]) => {
        const sameIpCollision =
          owners.length > 1 && new Set(owners.map((o) => o.node.ipAddress)).size < owners.length;
        return {
          port,
          owners,
          status:
            owners.length <= 1
              ? 'unique'
              : sameIpCollision
                ? 'critical'
                : 'warning',
        };
      });
  }, [allNodes]);

  // DMR ESSID table
  const dmrRows = useMemo(() => {
    const parsed = allNodes
      .map((node) => ({ node, dmr: parseDmrId(node.nodeId) }))
      .filter((entry) => entry.dmr.full !== null);

    const fullCounts = new Map<string, number>();
    for (const row of parsed) {
      if (row.dmr.full) {
        fullCounts.set(row.dmr.full, (fullCounts.get(row.dmr.full) || 0) + 1);
      }
    }

    return parsed.map((row) => ({
      ...row,
      duplicate: (fullCounts.get(row.dmr.full!) || 0) > 1,
    }));
  }, [allNodes]);

  const sampleWireFrame = useMemo(() => {
    return JSON.stringify(fleetState.localNode, null, 2);
  }, [fleetState.localNode]);

  return (
    <div className="space-y-6">
      <div className="border-b border-[#233042] pb-5">
        <h1 className="text-xl font-semibold tracking-tight text-[#E6EDF3]">
          RF Spectrum, ESSID &amp; Port Conflict Analyzer
        </h1>
        <p className="mt-1 text-sm text-[#8B9BB0]">
          Inspects the live fleet across the four collision rules implemented in{' '}
          <code className="font-mono text-xs text-[#D0DAE5]">/usr/local/sbin/radio-beacon.py</code>{' '}
          and previews the outbound UDP wire frame.
        </p>
      </div>

      {/* 70cm RF Spectrum Map */}
      <section className="rounded-lg border border-[#233042] bg-[#111822] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#E6EDF3]">
              70cm RF Channel Allocation Map
            </h2>
            <p className="text-xs text-[#8B9BB0]">
              Guard tolerance: ±{RF_CONFLICT_TOLERANCE_MHZ.toFixed(3)} MHz (±25 kHz) · Red markers
              indicate co-channel or adjacent-channel conflicts
            </p>
          </div>
          <span className="font-mono text-xs text-[#8B9BB0] tabular-nums">
            {spectrumBounds.min.toFixed(3)} – {spectrumBounds.max.toFixed(3)} MHz
          </span>
        </div>

        {uhfNodes.length === 0 ? (
          <p className="py-8 text-center text-xs text-[#8B9BB0]">
            No 70cm RF nodes currently configured in the fleet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <svg
              viewBox="0 0 960 170"
              className="w-full min-w-[700px] h-auto"
              role="img"
              aria-label="70cm RF frequency allocation spectrum chart"
            >
              {/* Baseline ruler */}
              <line x1="40" y1="125" x2="920" y2="125" stroke="#233042" strokeWidth="1.5" />

              {/* Ticks */}
              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const x = 40 + t * 880;
                const freq = spectrumBounds.min + t * (spectrumBounds.max - spectrumBounds.min);
                return (
                  <g key={t}>
                    <line x1={x} y1="120" x2={x} y2="132" stroke="#364B65" strokeWidth="1" />
                    <text
                      x={x}
                      y="150"
                      textAnchor="middle"
                      fill="#8B9BB0"
                      fontSize="11"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {freq.toFixed(3)} MHz
                    </text>
                  </g>
                );
              })}

              {/* Node spikes */}
              {uhfNodes.map((node, idx) => {
                const freq = node.rf.rxFreqMhz || 438.8;
                const ratio =
                  (freq - spectrumBounds.min) / (spectrumBounds.max - spectrumBounds.min);
                const x = 40 + Math.max(0, Math.min(1, ratio)) * 880;

                const hasConflict = fleetState.alerts.some(
                  (a) =>
                    (a.type === 'duplicate_cc_nac' ||
                      a.type === 'rf_overlap' ||
                      a.type === 'rf_proximity') &&
                    a.nodes.some((ref) => ref.instanceId === node.instanceId)
                );

                const tierY = idx % 2 === 0 ? 36 : 70;
                const strokeColor = hasConflict
                  ? '#EF4444'
                  : node.isLocal
                    ? '#38BDF8'
                    : '#22C55E';

                return (
                  <g key={node.instanceId}>
                    <line
                      x1={x}
                      y1={tierY + 14}
                      x2={x}
                      y2="125"
                      stroke={strokeColor}
                      strokeWidth={node.isLocal ? '2.5' : '1.75'}
                    />
                    <circle cx={x} cy="125" r="4" fill={strokeColor} />
                    <text
                      x={x}
                      y={tierY}
                      textAnchor="middle"
                      fill="#E6EDF3"
                      fontSize="11"
                      fontWeight="600"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {node.hostname}
                    </text>
                    <text
                      x={x}
                      y={tierY + 12}
                      textAnchor="middle"
                      fill="#94A3B8"
                      fontSize="10"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {freq.toFixed(4)} · {node.rf.toneOrCc || '--'}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </section>

      {/* Two-Column Matrix: DMR ESSID Audit & Gateway Port Map */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* DMR ID & ESSID Audit */}
        <section className="rounded-lg border border-[#233042] bg-[#111822] overflow-hidden">
          <div className="border-b border-[#233042] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#E6EDF3]">DMR ID &amp; ESSID Uniqueness</h2>
            <p className="mt-0.5 text-xs text-[#8B9BB0]">
              Hotspots sharing a 7-digit base ID must append unique 2-digit ESSIDs (01–99).
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#233042] bg-[#0E151E] text-[#8B9BB0]">
                  <th className="px-4 py-2.5 font-medium">Node</th>
                  <th className="px-4 py-2.5 font-medium">Base ID</th>
                  <th className="px-4 py-2.5 font-medium">ESSID</th>
                  <th className="px-4 py-2.5 text-right font-medium">Check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1B2635]">
                {dmrRows.map(({ node, dmr, duplicate }) => (
                  <tr key={node.instanceId}>
                    <td className="px-4 py-2.5">
                      <span className="font-mono font-semibold text-[#E6EDF3]">
                        {node.hostname}
                      </span>
                      <span className="ml-2 text-[#8B9BB0]">{node.callsign}</span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#D0DAE5] tabular-nums">
                      {dmr.base}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#D0DAE5] tabular-nums">
                      {dmr.essid ?? 'None'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">
                      {duplicate ? (
                        <span className="text-red-400">CRITICAL DUPLICATE</span>
                      ) : dmr.essid ? (
                        <span className="text-emerald-400">UNIQUE</span>
                      ) : (
                        <span className="text-amber-400">NO ESSID</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Gateway UDP Port Allocation */}
        <section className="rounded-lg border border-[#233042] bg-[#111822] overflow-hidden">
          <div className="border-b border-[#233042] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#E6EDF3]">Gateway UDP Port Table</h2>
            <p className="mt-0.5 text-xs text-[#8B9BB0]">
              Extracted from LocalPort, RemotePort, and RptPort in /etc/*gateway files.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#233042] bg-[#0E151E] text-[#8B9BB0]">
                  <th className="px-4 py-2.5 font-medium">UDP Port</th>
                  <th className="px-4 py-2.5 font-medium">Declared By</th>
                  <th className="px-4 py-2.5 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1B2635]">
                {portRows.map((row) => (
                  <tr key={row.port}>
                    <td className="px-4 py-2.5 font-mono font-semibold text-[#E6EDF3] tabular-nums">
                      {row.port}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#CBD5E1]">
                      {row.owners.map((o, idx) => (
                        <div key={`${o.node.instanceId}-${idx}`}>
                          {o.node.hostname} ({o.label})
                        </div>
                      ))}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold whitespace-nowrap">
                      {row.status === 'critical' ? (
                        <span className="text-red-400">HOST COLLISION</span>
                      ) : row.status === 'warning' ? (
                        <span className="text-amber-400">LAN OVERLAP</span>
                      ) : (
                        <span className="text-emerald-400">CLEAR</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Outbound UDP Beacon Frame Inspector */}
      <section className="rounded-lg border border-[#233042] bg-[#111822] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#233042] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[#E6EDF3]">
              Outbound Standardized UDP Beacon Frame
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-xs text-[#8B9BB0] tabular-nums">
              <span>Multicast {MULTICAST_GROUP}:{UDP_PORT}</span>
              <span aria-hidden="true">·</span>
              <span>Broadcast {BROADCAST_ADDR}:{UDP_PORT}</span>
              <span aria-hidden="true">·</span>
              <span>Interval 10s</span>
              <span aria-hidden="true">·</span>
              <span>{new Blob([sampleWireFrame]).size} bytes UTF-8</span>
            </div>
          </div>
          <span className="text-xs text-[#8B9BB0]">
            Interoperable with DVSwitch-Console · OverWatch-Radio-Console · DockStar
          </span>
        </div>
        <pre className="overflow-x-auto bg-[#0E151E] p-5 font-mono text-xs leading-relaxed text-[#CBD5E1]">
          {sampleWireFrame}
        </pre>
      </section>
    </div>
  );
};
