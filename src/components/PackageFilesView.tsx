import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import { PACKAGE_FILES, PackageFileSpec } from '../data/packageFiles';
import { triggerDownload } from '../lib/tarBuilder';

export const PackageFilesView: React.FC = () => {
  const [selectedId, setSelectedId] = useState<string>(PACKAGE_FILES[0].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const selectedFile: PackageFileSpec = useMemo(
    () => PACKAGE_FILES.find((f) => f.id === selectedId) || PACKAGE_FILES[0],
    [selectedId]
  );

  const lines = useMemo(() => selectedFile.content.split('\n'), [selectedFile.content]);
  const byteSize = useMemo(
    () => new Blob([selectedFile.content]).size,
    [selectedFile.content]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopiedId(selectedFile.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore if clipboard API restricted
    }
  };

  const handleDownloadSingle = () => {
    const blob = new Blob([selectedFile.content], { type: 'text/plain;charset=utf-8' });
    triggerDownload(blob, selectedFile.filename);
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#233042] pb-5">
        <h1 className="text-xl font-semibold tracking-tight text-[#E6EDF3]">
          Deployable Package Source Files
        </h1>
        <p className="mt-1 text-sm text-[#8B9BB0]">
          Production files ready for Raspberry Pi Pi-Star and WPSD hotspots. Zero external Python,
          PHP, or CDN dependencies.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* File List Sidebar */}
        <aside className="rounded-lg border border-[#233042] bg-[#111822] overflow-hidden self-start">
          <div className="border-b border-[#233042] px-4 py-3 text-xs font-semibold text-[#8B9BB0]">
            Bundle Contents ({PACKAGE_FILES.length} files)
          </div>
          <nav className="divide-y divide-[#1B2635]" aria-label="Package files">
            {PACKAGE_FILES.map((file) => {
              const isSelected = file.id === selectedFile.id;
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => setSelectedId(file.id)}
                  className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-sky-500/10 text-[#E6EDF3]'
                      : 'text-[#94A3B8] hover:bg-[#16202C] hover:text-[#E6EDF3]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <FileCode2
                      className={`h-4 w-4 shrink-0 ${
                        isSelected ? 'text-sky-400' : 'text-[#64748B]'
                      }`}
                    />
                    <span className="font-mono text-xs font-semibold truncate">
                      {file.filename}
                    </span>
                  </div>
                  <div className="mt-1 pl-6 font-mono text-[11px] text-[#64748B] truncate">
                    {file.targetPath}
                  </div>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* File Viewer Pane */}
        <section className="rounded-lg border border-[#233042] bg-[#111822] overflow-hidden min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#233042] px-5 py-4">
            <div className="min-w-0">
              <div className="font-mono text-sm font-semibold text-[#E6EDF3] break-all">
                {selectedFile.targetPath}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-xs text-[#8B9BB0] tabular-nums">
                <span>{selectedFile.language}</span>
                <span aria-hidden="true">·</span>
                <span>chmod {selectedFile.modeLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{lines.length} lines</span>
                <span aria-hidden="true">·</span>
                <span>{(byteSize / 1024).toFixed(1)} KB</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[#94A3B8] max-w-3xl">
                {selectedFile.summary}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#233042] bg-[#16202C] px-3 py-2 text-xs font-medium text-[#E6EDF3] hover:border-[#364B65] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedId === selectedFile.id ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedId === selectedFile.id ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleDownloadSingle}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#233042] bg-[#16202C] px-3 py-2 text-xs font-medium text-[#E6EDF3] hover:border-[#364B65] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Download File
              </button>
            </div>
          </div>

          <div className="max-h-[640px] overflow-auto bg-[#0D141D]">
            <table className="w-full border-collapse font-mono text-xs leading-5">
              <tbody>
                {lines.map((line, idx) => (
                  <tr key={idx} className="hover:bg-white/[0.02]">
                    <td className="select-none border-r border-[#1B2635] px-3 py-0.5 text-right text-[#4B5E76] tabular-nums w-12 align-top">
                      {idx + 1}
                    </td>
                    <td className="px-4 py-0.5 text-[#D0DAE5] whitespace-pre">
                      {line || ' '}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
