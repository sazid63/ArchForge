import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Scissors,
  Wrench,
  XCircle,
} from 'lucide-react';
import { BUILDING_PRESETS, FINISH_PALETTES, formatLength } from '../cad/presets';
import {
  BuildingSpec,
  CameraPreset,
  FinishPaletteId,
  LightingPreset,
  RoofStyle,
  VerificationReport,
} from '../cad/types';

export type DockTab = 'design' | 'view' | 'verify';

interface StudioControlDockProps {
  spec: BuildingSpec;
  onUpdateSpec: (next: BuildingSpec) => void;
  onParsePrompt: (prompt: string) => void;
  report: VerificationReport;
  onAutoFix: () => void;
  onInjectTestError: () => void;
  explodeAmount: number;
  onChangeExplode: (val: number) => void;
  cutawayMode: boolean;
  onToggleCutaway: () => void;
  showWireframe: boolean;
  onToggleWireframe: () => void;
  lighting: LightingPreset;
  onChangeLighting: (val: LightingPreset) => void;
  cameraPreset: CameraPreset;
  onSelectCamera: (val: CameraPreset) => void;
  dockOpen: boolean;
  onToggleDock: () => void;
  activeTab: DockTab;
  onChangeTab: (tab: DockTab) => void;
}

export function StudioControlDock({
  spec,
  onUpdateSpec,
  onParsePrompt,
  report,
  onAutoFix,
  onInjectTestError,
  explodeAmount,
  onChangeExplode,
  cutawayMode,
  onToggleCutaway,
  showWireframe,
  onToggleWireframe,
  lighting,
  onChangeLighting,
  cameraPreset,
  onSelectCamera,
  dockOpen,
  onToggleDock,
  activeTab,
  onChangeTab,
}: StudioControlDockProps) {
  const [promptText, setPromptText] = useState('');

  const handlePromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptText.trim()) return;
    onParsePrompt(promptText.trim());
    setPromptText('');
  };

  return (
    <div className="pointer-events-none fixed right-0 bottom-3 left-0 z-20 flex flex-col items-center px-3 sm:bottom-4 sm:px-5">
      {/* Dock collapse toggle tab attached to top edge */}
      <button
        type="button"
        onClick={onToggleDock}
        aria-expanded={dockOpen}
        aria-label={dockOpen ? 'Hide studio controls' : 'Show studio controls'}
        className="pointer-events-auto inline-flex items-center gap-1.5 rounded-t-md border border-b-0 border-[#CBD5E1] bg-white px-3.5 py-1.5 text-xs font-medium text-[#334155] shadow-xs transition-colors hover:bg-[#F8FAFC] hover:text-[#0F172A]"
      >
        {dockOpen ? (
          <>
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            Hide Controls
          </>
        ) : (
          <>
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            Controls · {report.isValidForExport ? `${report.passCount}/${report.checks.length} checks pass` : `${report.errorCount} errors`}
          </>
        )}
      </button>

      {/* Main Dock Container — solid opaque white surface (NO backdrop-blur over WebGL) */}
      {dockOpen && (
        <div
          className="pointer-events-auto w-full max-w-[960px] rounded-md border border-[#CBD5E1] bg-white shadow-lg"
          role="region"
          aria-label="3D Studio Control Dock"
        >
          {/* Dock tab header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-2">
            <div className="flex items-center gap-1" role="tablist" aria-label="Control categories">
              {(
                [
                  { id: 'design', label: 'Design' },
                  { id: 'view', label: 'View & Cutaway' },
                  {
                    id: 'verify',
                    label: report.isValidForExport
                      ? `Verify (${report.passCount}/${report.checks.length})`
                      : `Verify (${report.errorCount} err)`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => onChangeTab(tab.id)}
                  className={`whitespace-nowrap rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                    activeTab === tab.id
                      ? 'bg-[#EDF2FF] text-[#1D4ED8]'
                      : 'text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Quick Unit Toggle */}
            <div className="flex items-center gap-1 rounded bg-[#F1F5F9] p-0.5 text-xs">
              {(['metric', 'imperial'] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => onUpdateSpec({ ...spec, units: u })}
                  className={`whitespace-nowrap rounded px-2 py-1 font-medium transition-colors ${
                    spec.units === u
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  {u === 'metric' ? 'Meters' : 'Feet'}
                </button>
              ))}
            </div>
          </div>

          {/* Tab Panels */}
          <div className="max-h-[34vh] overflow-y-auto px-4 py-3.5">
            {activeTab === 'design' && (
              <div className="space-y-3.5">
                {/* Deterministic Prompt Bar + Presets */}
                <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
                  <form onSubmit={handlePromptSubmit} className="flex flex-1 gap-2">
                    <input
                      type="text"
                      value={promptText}
                      onChange={(e) => setPromptText(e.target.value)}
                      placeholder="Try: 2 story gable house 15x10m with garage, warm cedar"
                      aria-label="Describe building parameters"
                      className="min-w-0 flex-1 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1.5 text-xs text-[#111827] placeholder:text-[#64748B] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="whitespace-nowrap rounded-md bg-[#1D4ED8] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF]"
                    >
                      Apply
                    </button>
                  </form>

                  <div className="flex items-center gap-1 overflow-x-auto">
                    {BUILDING_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onUpdateSpec({ ...p, units: spec.units })}
                        className={`whitespace-nowrap rounded border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                          spec.id === p.id
                            ? 'border-[#1D4ED8] bg-[#EDF2FF] text-[#1D4ED8]'
                            : 'border-[#E2E8F0] bg-white text-[#4B5563] hover:bg-[#F8FAFC]'
                        }`}
                      >
                        {p.name.split(' ')[0]}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Compact Parametric Controls Row */}
                <div className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
                  <label className="block">
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-[#4B5563]">Width</span>
                      <span className="font-mono text-[#111827] tabular-nums">{formatLength(spec.widthM, spec.units, 1)}</span>
                    </div>
                    <input
                      type="range"
                      min={8.5}
                      max={20}
                      step={0.5}
                      value={spec.widthM}
                      onChange={(e) => onUpdateSpec({ ...spec, id: 'custom', widthM: Number(e.target.value) })}
                      className="cad-slider w-full"
                    />
                  </label>

                  <label className="block">
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-[#4B5563]">Depth</span>
                      <span className="font-mono text-[#111827] tabular-nums">{formatLength(spec.depthM, spec.units, 1)}</span>
                    </div>
                    <input
                      type="range"
                      min={7.2}
                      max={14}
                      step={0.4}
                      value={spec.depthM}
                      onChange={(e) => onUpdateSpec({ ...spec, id: 'custom', depthM: Number(e.target.value) })}
                      className="cad-slider w-full"
                    />
                  </label>

                  <div role="group" aria-label="Stories">
                    <span className="mb-1 block text-[11px] text-[#4B5563]">Stories</span>
                    <div className="flex gap-1">
                      {([1, 2, 3] as const).map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => onUpdateSpec({ ...spec, id: 'custom', stories: s })}
                          className={`flex-1 rounded border py-1 font-mono text-xs font-medium ${
                            spec.stories === s
                              ? 'border-[#1D4ED8] bg-[#EDF2FF] text-[#1D4ED8]'
                              : 'border-[#E2E8F0] text-[#4B5563] hover:bg-[#F8FAFC]'
                          }`}
                        >
                          {s}F
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="block">
                    <span className="mb-1 block text-[11px] text-[#4B5563]">Roof</span>
                    <select
                      value={spec.roofStyle}
                      onChange={(e) => {
                        const r = e.target.value as RoofStyle;
                        onUpdateSpec({
                          ...spec,
                          id: 'custom',
                          roofStyle: r,
                          roofPitchDeg: r === 'flat' ? 3 : r === 'shed' ? 14 : 24,
                        });
                      }}
                      className="w-full rounded border border-[#E2E8F0] bg-white px-2 py-1 text-xs text-[#111827]"
                    >
                      <option value="flat">Flat Parapet</option>
                      <option value="gable">Gable</option>
                      <option value="hip">Hip</option>
                      <option value="shed">Shed</option>
                    </select>
                  </label>

                  <div className="flex flex-col justify-end gap-1">
                    <span className="text-[11px] text-[#4B5563]">Wings</span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => onUpdateSpec({ ...spec, id: 'custom', hasGarage: !spec.hasGarage })}
                        className={`flex-1 rounded border py-1 text-[11px] font-medium ${
                          spec.hasGarage
                            ? 'border-[#1D4ED8] bg-[#EDF2FF] text-[#1D4ED8]'
                            : 'border-[#E2E8F0] text-[#4B5563]'
                        }`}
                      >
                        Garage
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateSpec({ ...spec, id: 'custom', hasPorch: !spec.hasPorch })}
                        className={`flex-1 rounded border py-1 text-[11px] font-medium ${
                          spec.hasPorch
                            ? 'border-[#1D4ED8] bg-[#EDF2FF] text-[#1D4ED8]'
                            : 'border-[#E2E8F0] text-[#4B5563]'
                        }`}
                      >
                        Porch
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col justify-end gap-1">
                    <span className="text-[11px] text-[#4B5563]">Finish</span>
                    <div className="flex items-center gap-1.5 py-0.5">
                      {(Object.keys(FINISH_PALETTES) as FinishPaletteId[]).map((fid) => (
                        <button
                          key={fid}
                          type="button"
                          onClick={() => onUpdateSpec({ ...spec, finishId: fid })}
                          aria-label={`Apply ${FINISH_PALETTES[fid].name} finish`}
                          title={FINISH_PALETTES[fid].name}
                          className={`h-6 w-6 rounded-full border-2 transition-transform ${
                            spec.finishId === fid ? 'scale-110 border-[#1D4ED8]' : 'border-[#CBD5E1] hover:scale-105'
                          }`}
                          style={{ backgroundColor: FINISH_PALETTES[fid].swatchHex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'view' && (
              <div className="flex flex-wrap items-center justify-between gap-5">
                {/* Camera Presets */}
                <div>
                  <p className="mb-1.5 text-[11px] font-medium text-[#4B5563]">Camera Angle</p>
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { id: 'iso', label: 'Iso' },
                        { id: 'front', label: 'South' },
                        { id: 'rear', label: 'North' },
                        { id: 'east', label: 'East' },
                        { id: 'west', label: 'West' },
                        { id: 'top', label: 'Top' },
                      ] as const
                    ).map((cam) => (
                      <button
                        key={cam.id}
                        type="button"
                        onClick={() => onSelectCamera(cam.id)}
                        className={`rounded border px-2.5 py-1 text-xs font-medium ${
                          cameraPreset === cam.id
                            ? 'border-[#1D4ED8] bg-[#EDF2FF] text-[#1D4ED8]'
                            : 'border-[#E2E8F0] text-[#4B5563] hover:bg-[#F8FAFC]'
                        }`}
                      >
                        {cam.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Exploded Stories Slider */}
                <label className="block min-w-[160px]">
                  <div className="mb-1.5 flex justify-between text-[11px] font-medium text-[#4B5563]">
                    <span>Explode Stories</span>
                    <span className="font-mono text-[#111827] tabular-nums">{Math.round(explodeAmount * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={explodeAmount}
                    onChange={(e) => onChangeExplode(Number(e.target.value))}
                    className="cad-slider w-full"
                  />
                </label>

                {/* Cutaway & CAD Edge Toggles */}
                <div>
                  <p className="mb-1.5 text-[11px] font-medium text-[#4B5563]">Display</p>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onToggleCutaway}
                      className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium ${
                        cutawayMode
                          ? 'border-[#1D4ED8] bg-[#EDF2FF] text-[#1D4ED8]'
                          : 'border-[#E2E8F0] text-[#4B5563] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <Scissors className="h-3 w-3" aria-hidden="true" />
                      Cutaway
                    </button>
                    <button
                      type="button"
                      onClick={onToggleWireframe}
                      className={`rounded border px-2.5 py-1 text-xs font-medium ${
                        showWireframe
                          ? 'border-[#1D4ED8] bg-[#EDF2FF] text-[#1D4ED8]'
                          : 'border-[#E2E8F0] text-[#4B5563] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      CAD Edges
                    </button>
                  </div>
                </div>

                {/* Lighting Mood */}
                <div>
                  <p className="mb-1.5 text-[11px] font-medium text-[#4B5563]">Lighting</p>
                  <div className="flex items-center gap-1">
                    {(['daylight', 'golden', 'overcast'] as const).map((l) => (
                      <button
                        key={l}
                        type="button"
                        onClick={() => onChangeLighting(l)}
                        className={`rounded border px-2.5 py-1 text-xs font-medium capitalize ${
                          lighting === l
                            ? 'border-[#1D4ED8] bg-[#EDF2FF] text-[#1D4ED8]'
                            : 'border-[#E2E8F0] text-[#4B5563] hover:bg-[#F8FAFC]'
                        }`}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'verify' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-[#4B5563]">
                    {report.isValidForExport
                      ? `All ${report.checks.length} deterministic geometric, IRC, MEP & DXF checks pass.`
                      : `${report.errorCount} violation(s) detected. Export is blocked until resolved.`}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onInjectTestError}
                      className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs font-medium text-[#4B5563] hover:bg-[#F8FAFC]"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 text-[#B45309]" aria-hidden="true" />
                      Test Fault Detection
                    </button>
                    {!report.isValidForExport && (
                      <button
                        type="button"
                        onClick={onAutoFix}
                        className="inline-flex items-center gap-1 rounded bg-[#1D4ED8] px-3 py-1 text-xs font-medium text-white hover:bg-[#1E40AF]"
                      >
                        <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                        Auto-Fix All
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
                  {report.checks.map((c) => (
                    <div
                      key={c.id}
                      className={`flex items-start gap-2 rounded border px-2.5 py-1.5 text-xs ${
                        c.severity === 'error'
                          ? 'border-[#FECACA] bg-[#FEF2F2] text-[#7F1D1D]'
                          : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#111827]'
                      }`}
                    >
                      {c.severity === 'pass' ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#15803D]" aria-hidden="true" />
                      ) : (
                        <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B91C1C]" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {c.code} · {c.title}
                        </p>
                        <p className="truncate font-mono text-[10.5px] opacity-80 tabular-nums">
                          {c.measured} ({c.requirement})
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
