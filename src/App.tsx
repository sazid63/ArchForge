import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { exportBuildingToDxf } from './cad/dxfExporter';
import { generateBuilding } from './cad/engine';
import { BUILDING_PRESETS, formatArea, formatLength, parseSpecFromPrompt } from './cad/presets';
import { BuildingSpec, CameraPreset, LightingPreset, ViewMode } from './cad/types';
import { autoFixBuildingSpec, verifyBuilding } from './cad/verifier';
import { BuildingViewport } from './components/BuildingViewport';
import { DxfExportView } from './components/DxfExportView';
import { FloorplanView } from './components/FloorplanView';
import { ModelBlueprintView } from './components/ModelBlueprintView';
import { DockTab, StudioControlDock } from './components/StudioControlDock';
import { DEFAULT_2B_CONFIG, TransformerConfig } from './model/architecture';
import { triggerFileDownload } from './utils/zipBuilder';

const STORAGE_SPEC_KEY = 'archforge_building_spec_v1';
const STORAGE_MODEL_KEY = 'archforge_model_cfg_v1';

function loadInitialSpec(): BuildingSpec {
  try {
    const raw = localStorage.getItem(STORAGE_SPEC_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as BuildingSpec;
      if (parsed && typeof parsed.widthM === 'number' && typeof parsed.stories === 'number') {
        return parsed;
      }
    }
  } catch {
    // Ignore storage read failures
  }
  return BUILDING_PRESETS[0];
}

function loadInitialModelConfig(): TransformerConfig {
  try {
    const raw = localStorage.getItem(STORAGE_MODEL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as TransformerConfig;
      if (parsed && typeof parsed.dModel === 'number' && typeof parsed.nLayers === 'number') {
        return parsed;
      }
    }
  } catch {
    // Ignore storage read failures
  }
  return DEFAULT_2B_CONFIG;
}

export default function App() {
  const [viewMode, setViewMode] = useState<ViewMode>('studio');
  const [spec, setSpec] = useState<BuildingSpec>(loadInitialSpec);
  const [modelConfig, setModelConfig] = useState<TransformerConfig>(loadInitialModelConfig);

  // 3D viewport presentation state
  const [explodeAmount, setExplodeAmount] = useState(0);
  const [cutawayMode, setCutawayMode] = useState(false);
  const [showWireframe, setShowWireframe] = useState(false);
  const [lighting, setLighting] = useState<LightingPreset>('daylight');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('iso');
  const [cameraTrigger, setCameraTrigger] = useState(0);
  const [dockOpen, setDockOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [dockTab, setDockTab] = useState<DockTab>('design');
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Persist design & model configuration in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SPEC_KEY, JSON.stringify(spec));
    } catch {
      // Ignore quota errors
    }
  }, [spec]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MODEL_KEY, JSON.stringify(modelConfig));
    } catch {
      // Ignore quota errors
    }
  }, [modelConfig]);

  // Keyboard shortcut 'H' toggles 3D Studio bottom dock
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const building = useMemo(() => generateBuilding(spec), [spec]);
  const report = useMemo(() => verifyBuilding(building), [building]);

  const handleParsePrompt = useCallback(
    (prompt: string) => {
      const { spec: parsed, appliedNotes } = parseSpecFromPrompt(prompt, spec);
      setSpec(parsed);
      notify(
        appliedNotes.length > 0
          ? `Updated: ${appliedNotes.slice(0, 3).join(' · ')}`
          : 'No recognized constraints changed — try specifying stories, size, or roof.'
      );
    },
    [spec, notify]
  );

  const handleAutoFix = useCallback(() => {
    setSpec((prev) => autoFixBuildingSpec(prev));
    notify('Auto-fixed building constraints to full IRC compliance');
  }, [notify]);

  const handleLoadSpec = useCallback(
    (nextSpec: BuildingSpec) => {
      setSpec(nextSpec);
      setViewMode('studio');
      notify(`Loaded ${nextSpec.name} into 3D Studio`);
    },
    [notify]
  );

  const handleInjectTestError = useCallback(() => {
    setSpec((prev) => ({
      ...prev,
      id: 'test-fault',
      entryDoorWidthM: 0.68,
      ceilingHeightM: 2.08,
      stairRiserOverrideMm: 224,
      windowRatio: 0.05,
    }));
    notify('Injected 4 code violations — verifier blocked export');
  }, [notify]);

  const handlePrimaryExport = useCallback(() => {
    if (!report.isValidForExport) {
      setViewMode('dxf');
      notify('Export blocked by verification engine — click Auto-Fix Violations');
      return;
    }
    const { content, stats } = exportBuildingToDxf(building);
    triggerFileDownload(content, `${building.spec.id}.dxf`, 'application/dxf');
    notify(`Exported ${building.spec.id}.dxf (${(stats.byteSize / 1024).toFixed(1)} KB)`);
  }, [building, report.isValidForExport, notify]);

  const handleSelectCamera = useCallback((preset: CameraPreset) => {
    setCameraPreset(preset);
    setCameraTrigger((n) => n + 1);
  }, []);

  const navItems: Array<{ id: ViewMode; label: string; shortLabel: string }> = [
    { id: 'studio', label: '3D Studio', shortLabel: '3D' },
    { id: 'floorplan', label: 'Floorplan', shortLabel: 'Plan' },
    { id: 'model', label: '2B Model', shortLabel: '2B' },
    { id: 'dxf', label: 'AutoCAD DXF', shortLabel: 'DXF' },
  ];

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#F6F7F8]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[#DDE2E7] bg-white px-3 sm:gap-8 sm:px-6">
        {/* Zone 1: Single wordmark */}
        <button
          type="button"
          onClick={() => setViewMode('studio')}
          className="shrink-0 whitespace-nowrap font-display text-base font-bold tracking-tight text-[#111827] sm:text-lg"
        >
          ArchForge
        </button>

        {/* Zone 2: 4 concise single-line nav links */}
        <nav aria-label="Workspace sections" className="flex items-center gap-3 sm:gap-6">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setViewMode(item.id)}
              aria-current={viewMode === item.id ? 'page' : undefined}
              className={`shrink-0 whitespace-nowrap border-b-2 py-4 text-xs font-medium transition-colors sm:text-sm ${
                viewMode === item.id
                  ? 'border-[#1D4ED8] text-[#111827]'
                  : 'border-transparent text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              <span className="sm:hidden">{item.shortLabel}</span>
              <span className="hidden sm:inline">{item.label}</span>
            </button>
          ))}
        </nav>

        {/* Zone 3: 1 primary action */}
        <button
          type="button"
          onClick={handlePrimaryExport}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-[#1D4ED8] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF]"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Export DXF</span>
          <span className="sm:hidden">DXF</span>
        </button>
      </header>

      {/* Active Workspace */}
      <main className="relative min-h-0 flex-1 overflow-hidden">
        {viewMode === 'studio' && (
          <div className="relative h-full w-full">
            <BuildingViewport
              building={building}
              explodeAmount={explodeAmount}
              cutawayMode={cutawayMode}
              showWireframe={showWireframe}
              lighting={lighting}
              cameraPreset={cameraPreset}
              cameraTrigger={cameraTrigger}
            />

            {/* Minimal Top-Left Unboxed Title & Dimension Readout */}
            <div className="pointer-events-none absolute top-4 left-4 z-10 max-w-[calc(100%-2rem)] sm:top-5 sm:left-6">
              <h1 className="font-display text-lg font-semibold tracking-tight text-[#0F172A] sm:text-xl">
                {spec.name}
              </h1>
              <p className="mt-0.5 font-mono text-xs text-[#334155] tabular-nums">
                {formatLength(spec.widthM, spec.units, 1)} × {formatLength(spec.depthM, spec.units, 1)} ·{' '}
                {spec.stories} {spec.stories === 1 ? 'story' : 'stories'} ·{' '}
                {formatArea(building.totalFloorAreaM2, spec.units)} ·{' '}
                <span className={report.isValidForExport ? 'text-[#15803D]' : 'text-[#B91C1C]'}>
                  {report.isValidForExport
                    ? `${report.passCount}/${report.checks.length} verified`
                    : `${report.errorCount} code errors`}
                </span>
              </p>
            </div>

            {/* Unified Collapsible Bottom Control Dock */}
            <StudioControlDock
              spec={spec}
              onUpdateSpec={setSpec}
              onParsePrompt={handleParsePrompt}
              report={report}
              onAutoFix={handleAutoFix}
              onInjectTestError={handleInjectTestError}
              explodeAmount={explodeAmount}
              onChangeExplode={setExplodeAmount}
              cutawayMode={cutawayMode}
              onToggleCutaway={() => setCutawayMode((v) => !v)}
              showWireframe={showWireframe}
              onToggleWireframe={() => setShowWireframe((v) => !v)}
              lighting={lighting}
              onChangeLighting={setLighting}
              cameraPreset={cameraPreset}
              onSelectCamera={handleSelectCamera}
              dockOpen={dockOpen}
              onToggleDock={() => setDockOpen((v) => !v)}
              activeTab={dockTab}
              onChangeTab={setDockTab}
            />
          </div>
        )}

        {viewMode === 'floorplan' && <FloorplanView building={building} />}

        {viewMode === 'model' && (
          <ModelBlueprintView
            config={modelConfig}
            onChangeConfig={setModelConfig}
            building={building}
            onLoadSpec={handleLoadSpec}
            onNotify={notify}
          />
        )}

        {viewMode === 'dxf' && (
          <DxfExportView
            building={building}
            report={report}
            onAutoFix={handleAutoFix}
            onNotify={notify}
          />
        )}

        {/* Quiet ephemeral toast notification */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none fixed top-16 right-4 z-50 rounded-md border border-[#1E293B] bg-[#0F172A] px-3.5 py-2 text-xs font-medium text-white shadow-md sm:right-6"
          >
            {toast}
          </div>
        )}
      </main>
    </div>
  );
}
