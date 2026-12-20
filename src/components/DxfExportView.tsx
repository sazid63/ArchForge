import { useMemo } from 'react';
import { CheckCircle2, Download, FileJson, Wrench, XCircle } from 'lucide-react';
import { exportBuildingToDxf } from '../cad/dxfExporter';
import { GeneratedBuilding, VerificationReport } from '../cad/types';
import { triggerFileDownload } from '../utils/zipBuilder';

interface DxfExportViewProps {
  building: GeneratedBuilding;
  report: VerificationReport;
  onAutoFix: () => void;
  onNotify: (msg: string) => void;
}

export function DxfExportView({ building, report, onAutoFix, onNotify }: DxfExportViewProps) {
  const { content, stats } = useMemo(() => exportBuildingToDxf(building), [building]);

  const previewLines = useMemo(() => {
    const all = content.split(/\r?\n/);
    if (all.length <= 240) return content;
    return [
      ...all.slice(0, 140),
      '',
      `... (${(all.length - 200).toLocaleString()} intermediate DXF entity lines omitted from preview) ...`,
      '',
      ...all.slice(-60),
    ].join('\n');
  }, [content]);

  const handleDownloadDxf = () => {
    triggerFileDownload(content, `${building.spec.id}.dxf`, 'application/dxf');
    onNotify(`Exported ${building.spec.id}.dxf (${Math.round(stats.byteSize / 1024)} KB)`);
  };

  const handleDownloadJson = () => {
    triggerFileDownload(
      JSON.stringify({ spec: building.spec, verification: report, stats }, null, 2),
      `${building.spec.id}-ir.json`,
      'application/json'
    );
    onNotify(`Exported ${building.spec.id}-ir.json`);
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F6F7F8]">
      <div className="mx-auto max-w-[1200px] space-y-8 px-4 py-8 sm:px-8">
        <section className="flex flex-col justify-between gap-6 border-b border-[#DDE2E7] pb-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-[#64748B]">
              AutoCAD R2010 · AC1024 ASCII · Z-Up CAD Coordinate Frame
            </p>
            <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-[#111827]">
              AutoCAD DXF Output
            </h1>
            <p className="mt-2 text-sm text-[#4B5563]">
              Direct output for AutoCAD, LibreCAD, FreeCAD, BricsCAD, and Rhino. Every wall, slab, roof plane,
              door swing arc, structural column, and room label is assigned to a standard AIA architectural layer.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2.5 md:flex-nowrap">
            {!report.isValidForExport && (
              <button
                type="button"
                onClick={onAutoFix}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#B45309] bg-white px-3.5 py-2.5 text-sm font-medium text-[#92400E] hover:bg-[#FFFBEB]"
              >
                <Wrench className="h-4 w-4" aria-hidden="true" />
                Auto-Fix Violations
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#DDE2E7] bg-white px-3.5 py-2.5 text-sm font-medium text-[#111827] hover:bg-[#F6F7F8]"
            >
              <FileJson className="h-4 w-4" aria-hidden="true" />
              Export IR JSON
            </button>
            <button
              type="button"
              onClick={handleDownloadDxf}
              disabled={!report.isValidForExport}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-4 py-2.5 text-sm font-medium text-white transition-colors ${
                report.isValidForExport
                  ? 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
                  : 'cursor-not-allowed bg-[#94A3B8]'
              }`}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Download .dxf
            </button>
          </div>
        </section>

        {/* Export Gate Banner */}
        <section
          className={`flex items-start gap-3 rounded-md border px-5 py-3.5 text-sm ${
            report.isValidForExport
              ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#14532D]'
              : 'border-[#FECACA] bg-[#FEF2F2] text-[#7F1D1D]'
          }`}
        >
          {report.isValidForExport ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" aria-hidden="true" />
          ) : (
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
          )}
          <div>
            <p className="font-medium">
              {report.isValidForExport
                ? `Export gate passed · ${report.passCount}/${report.checks.length} geometric, IRC, MEP & DXF checks verified`
                : `Export blocked · ${report.errorCount} code or geometry error(s) detected`}
            </p>
            <p className="mt-0.5 text-xs opacity-90">
              {report.isValidForExport
                ? `${stats.totalLines.toLocaleString()} DXF lines · ${(stats.byteSize / 1024).toFixed(1)} KB · balanced SECTION/ENDSEC markers and closed 3DFACE solids.`
                : 'Resolve the failing checks with Auto-Fix Violations or edit the parameters in 3D Studio before exporting.'}
            </p>
          </div>
        </section>

        <section className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Layer Schedule */}
          <div className="space-y-6 lg:col-span-4">
            <div className="rounded-md border border-[#DDE2E7] bg-white p-5">
              <h2 className="font-display text-base font-semibold text-[#111827]">
                Layer Schedule
              </h2>
              <div className="mt-3 divide-y divide-[#F1F5F9] text-xs">
                {Object.entries(stats.layerCounts)
                  .sort((a, b) => b[1] - a[1])
                  .map(([layer, count]) => (
                    <div key={layer} className="flex items-center justify-between py-2">
                      <span className="font-mono text-[#111827]">{layer}</span>
                      <span className="font-mono text-[#64748B] tabular-nums">{count} entities</span>
                    </div>
                  ))}
              </div>
            </div>

            <div className="rounded-md border border-[#DDE2E7] bg-white p-5">
              <h2 className="font-display text-base font-semibold text-[#111827]">
                Entity Totals
              </h2>
              <div className="mt-3 divide-y divide-[#F1F5F9] text-xs">
                {Object.entries(stats.entityCounts).map(([entity, count]) => (
                  <div key={entity} className="flex items-center justify-between py-2">
                    <span className="font-mono text-[#111827]">{entity}</span>
                    <span className="font-mono text-[#64748B] tabular-nums">{count.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Raw DXF Source Inspector */}
          <div className="overflow-hidden rounded-md border border-[#DDE2E7] bg-white lg:col-span-8">
            <div className="flex items-center justify-between border-b border-[#DDE2E7] bg-[#F8FAFC] px-4 py-2.5">
              <span className="font-mono text-xs font-medium text-[#111827]">
                {building.spec.id}.dxf
              </span>
              <span className="font-mono text-xs text-[#64748B] tabular-nums">
                {stats.totalLines.toLocaleString()} lines · {(stats.byteSize / 1024).toFixed(1)} KB
              </span>
            </div>
            <pre className="max-h-[540px] overflow-auto bg-[#0F172A] p-5 font-mono text-xs leading-relaxed text-[#E2E8F0]">
              <code>{previewLines}</code>
            </pre>
          </div>
        </section>
      </div>
    </div>
  );
}
