import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FolderArchive,
  RefreshCw,
} from 'lucide-react';
import { exportBuildingToDxf } from '../cad/dxfExporter';
import { BuildingSpec, GeneratedBuilding } from '../cad/types';
import {
  calculateMemoryBudget,
  calculateParameterBreakdown,
  CadTokenKind,
  estimateClusterSchedules,
  tokenizeBuildingToCadStream,
  TrainingPrecision,
  TransformerConfig,
} from '../model/architecture';
import {
  buildGrammarTrace,
  formatDatasetAsJsonl,
  formatDpoPairsAsJsonl,
  generateSyntheticDataset,
} from '../model/datasetGenerator';
import { generatePyTorchRepo } from '../model/pytorchTemplates';
import { buildZipArchive, triggerFileDownload } from '../utils/zipBuilder';

interface ModelBlueprintViewProps {
  config: TransformerConfig;
  onChangeConfig: (next: TransformerConfig) => void;
  building: GeneratedBuilding;
  onLoadSpec: (spec: BuildingSpec) => void;
  onNotify: (msg: string) => void;
}

type WorkbenchTab = 'architecture' | 'dataset' | 'grammar' | 'pytorch';

const TOKEN_COLORS: Record<CadTokenKind, string> = {
  struct: 'text-[#1D4ED8]',
  opcode: 'text-[#0F766E]',
  layer: 'text-[#6D28D9]',
  room: 'text-[#B45309]',
  param: 'text-[#334155]',
  coord: 'text-[#475569]',
};

const PIPELINE_STAGES = [
  {
    stage: 'Stage 1',
    name: 'Verified Synthetic Corpus',
    script: 'data_gen.py',
    detail: 'Rejection-samples millions of parametric homes; only 18/18 verified designs enter the corpus plus fault-injected DPO pairs.',
  },
  {
    stage: 'Stage 2',
    name: 'From-Scratch Pre-Training',
    script: 'train.py',
    detail: 'Trains 2.008B random-init weights in BF16 with DDP, QK-Norm, RoPE, GQA, memory-mapped shards, and router/logit Z-loss.',
  },
  {
    stage: 'Stage 3',
    name: 'GRPO / RLVR Alignment',
    script: 'grpo_train.py',
    detail: 'Optimizes completions directly against the deterministic 18-rule geometric/IRC/MEP/DXF verifier reward with k3 KL regularization.',
  },
  {
    stage: 'Stage 4',
    name: 'Grammar-Constrained Inference',
    script: 'inference.py',
    detail: 'Masks invalid syntax and out-of-bounds dimensions to −∞ during decoding, then compiles verified AC1024 .dxf files.',
  },
] as const;

export function ModelBlueprintView({
  config,
  onChangeConfig,
  building,
  onLoadSpec,
  onNotify,
}: ModelBlueprintViewProps) {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('architecture');
  const [activeFile, setActiveFile] = useState('model.py');
  const [copied, setCopied] = useState(false);

  // Synthetic dataset & DPO state
  const [batchSize, setBatchSize] = useState<10 | 25 | 50 | 100>(25);
  const [seed, setSeed] = useState(2026);
  const [selectedGrammarStep, setSelectedGrammarStep] = useState(0);

  const params = useMemo(() => calculateParameterBreakdown(config), [config]);
  const memory = useMemo(() => calculateMemoryBudget(config, params), [config, params]);
  const schedules = useMemo(() => estimateClusterSchedules(config, params), [config, params]);
  const repoFiles = useMemo(() => generatePyTorchRepo(config), [config]);
  const tokenStream = useMemo(() => tokenizeBuildingToCadStream(building), [building]);

  const datasetBatch = useMemo(() => generateSyntheticDataset(batchSize, seed), [batchSize, seed]);

  const grammarTrace = useMemo(
    () => buildGrammarTrace(building.spec.widthM, building.spec.depthM, building.spec.roofStyle),
    [building.spec.widthM, building.spec.depthM, building.spec.roofStyle]
  );

  const clampedStepIdx = Math.min(selectedGrammarStep, grammarTrace.length - 1);
  const activeGrammarStep = grammarTrace[clampedStepIdx];
  const currentFile = repoFiles.find((f) => f.path === activeFile) ?? repoFiles[0];

  const handleCopyFile = async () => {
    try {
      await navigator.clipboard.writeText(currentFile.content);
      setCopied(true);
      onNotify(`Copied ${currentFile.path} to clipboard`);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify('Clipboard access blocked — use Save File instead.');
    }
  };

  const handleDownloadFile = () => {
    triggerFileDownload(
      currentFile.content,
      currentFile.path,
      currentFile.language === 'markdown' ? 'text/markdown' : 'text/x-python'
    );
    onNotify(`Downloaded ${currentFile.path}`);
  };

  const handleDownloadSftJsonl = () => {
    const jsonl = formatDatasetAsJsonl(datasetBatch.samples);
    triggerFileDownload(jsonl, `archforge-sft-${batchSize}-seed${seed}.jsonl`, 'application/x-ndjson');
    onNotify(`Exported ${datasetBatch.acceptedCount} verified SFT samples (.jsonl)`);
  };

  const handleDownloadDpoJsonl = () => {
    const jsonl = formatDpoPairsAsJsonl(datasetBatch.dpoPairs);
    triggerFileDownload(jsonl, `archforge-dpo-${datasetBatch.dpoPairs.length}-seed${seed}.jsonl`, 'application/x-ndjson');
    onNotify(`Exported ${datasetBatch.dpoPairs.length} DPO preference pairs (.jsonl)`);
  };

  const handleDownloadZip = () => {
    const dxf = exportBuildingToDxf(building);
    const sftJsonl = formatDatasetAsJsonl(datasetBatch.samples);
    const dpoJsonl = formatDpoPairsAsJsonl(datasetBatch.dpoPairs);
    const entries = [
      ...repoFiles.map((f) => ({ name: `archforge-2b/${f.path}`, content: f.content })),
      {
        name: `archforge-2b/samples/${building.spec.id}.dxf`,
        content: dxf.content,
      },
      {
        name: `archforge-2b/samples/sft_verified_${datasetBatch.acceptedCount}.jsonl`,
        content: sftJsonl,
      },
      {
        name: `archforge-2b/samples/dpo_pairs_${datasetBatch.dpoPairs.length}.jsonl`,
        content: dpoJsonl,
      },
      {
        name: `archforge-2b/config.json`,
        content: JSON.stringify(
          {
            ...config,
            exactParams: params.totalParams,
            verifierChecks: 18,
            datasetSeed: seed,
            datasetSamplesBundled: datasetBatch.acceptedCount,
            dpoPairsBundled: datasetBatch.dpoPairs.length,
          },
          null,
          2
        ),
      },
    ];
    const zipBytes = buildZipArchive(entries);
    triggerFileDownload(zipBytes, 'archforge-2b-training-kit.zip', 'application/zip');
    onNotify(`Downloaded 10-file PyTorch 2B kit + ${datasetBatch.acceptedCount} SFT & ${datasetBatch.dpoPairs.length} DPO samples`);
  };

  const update = <K extends keyof TransformerConfig>(key: K, value: TransformerConfig[K]) => {
    onChangeConfig({ ...config, [key]: value });
  };

  const isTargetBand = params.totalParamsBillions >= 1.9 && params.totalParamsBillions <= 2.15;
  const meanReward =
    datasetBatch.samples.length > 0
      ? datasetBatch.samples.reduce((sum, s) => sum + s.reward, 0) / datasetBatch.samples.length
      : 0;

  const tabs: Array<{ id: WorkbenchTab; label: string }> = [
    { id: 'architecture', label: 'Architecture' },
    { id: 'dataset', label: `Dataset & DPO (${datasetBatch.acceptedCount})` },
    { id: 'grammar', label: 'Grammar Mask' },
    { id: 'pytorch', label: `PyTorch Kit (${repoFiles.length})` },
  ];

  return (
    <div className="h-full overflow-y-auto bg-[#F6F7F8]">
      <div className="mx-auto max-w-[1200px] space-y-6 px-4 py-8 sm:px-8">
        {/* Honest Engineering Header */}
        <section className="flex flex-col justify-between gap-5 border-b border-[#DDE2E7] pb-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-[#64748B]">
              From-Scratch Architecture · Zero Pretrained Weights · 18-Rule Verifier Loop
            </p>
            <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-[#111827]">
              ArchForge 2B Training Workbench
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#4B5563]">
              A real 2-billion-parameter model cannot be pre-trained inside a browser (~40B tokens, ~50 GB VRAM/replica).
              This workbench delivers the exact parameter math, 18-rule verified SFT &amp; DPO dataset generator,
              finite-state grammar decoder trace, and complete 10-file PyTorch + GRPO codebase to train your model from
              random initialization.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadZip}
            className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF]"
          >
            <FolderArchive className="h-4 w-4" aria-hidden="true" />
            Download Training Kit (.zip)
          </button>
        </section>

        {/* Sub-Navigation Tabs */}
        <div
          role="tablist"
          aria-label="2B model workbench sections"
          className="flex flex-wrap items-center gap-1 border-b border-[#DDE2E7]"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                activeTab === tab.id
                  ? 'border-[#1D4ED8] text-[#111827]'
                  : 'border-transparent text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* TAB 1: ARCHITECTURE & 4-STAGE PIPELINE */}
        {activeTab === 'architecture' && (
          <div className="space-y-8">
            <section className="grid grid-cols-2 gap-6 border-b border-[#DDE2E7] pb-6 lg:grid-cols-4">
              <div>
                <p className="text-xs text-[#64748B]">Exact Parameters</p>
                <p className="mt-1 font-mono text-2xl font-medium text-[#111827] tabular-nums">
                  {params.totalParamsBillions.toFixed(3)}B
                </p>
                <p className="mt-0.5 font-mono text-xs text-[#64748B] tabular-nums">
                  {params.totalParams.toLocaleString('en-US')}
                  {isTargetBand ? ' · on 2B target' : ' · custom size'}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Optimal Training Corpus</p>
                <p className="mt-1 font-mono text-2xl font-medium text-[#111827] tabular-nums">
                  {(params.chinchillaTokens / 1e9).toFixed(1)}B
                </p>
                <p className="mt-0.5 text-xs text-[#64748B]">tokens (Chinchilla 20× ratio)</p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Training VRAM / Replica</p>
                <p className="mt-1 font-mono text-2xl font-medium text-[#111827] tabular-nums">
                  {memory.totalTrainingGb.toFixed(1)} GB
                </p>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  {config.precision.toUpperCase()} + FP32 AdamW states
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Inference Footprint</p>
                <p className="mt-1 font-mono text-2xl font-medium text-[#111827] tabular-nums">
                  {memory.inferenceGb.toFixed(1)} GB
                </p>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  GQA {params.gqaRatio}:1 · {config.maxSeqLen.toLocaleString()} ctx
                </p>
              </div>
            </section>

            <section className="grid grid-cols-1 gap-8 lg:grid-cols-12">
              <div className="space-y-5 rounded-md border border-[#DDE2E7] bg-white p-6 lg:col-span-5">
                <h2 className="font-display text-lg font-semibold text-[#111827]">
                  Architecture Hyperparameters
                </h2>

                <div className="space-y-4">
                  <label className="block">
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="font-medium text-[#374151]">Transformer layers</span>
                      <span className="font-mono text-[#111827] tabular-nums">{config.nLayers}</span>
                    </div>
                    <input
                      type="range"
                      min={12}
                      max={36}
                      step={1}
                      value={config.nLayers}
                      onChange={(e) => update('nLayers', Number(e.target.value))}
                      className="cad-slider w-full"
                    />
                  </label>

                  <label className="block">
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="font-medium text-[#374151]">Hidden dimension (d_model)</span>
                      <span className="font-mono text-[#111827] tabular-nums">{config.dModel}</span>
                    </div>
                    <select
                      value={config.dModel}
                      onChange={(e) => {
                        const nextD = Number(e.target.value);
                        const nextHeads = nextD === 2048 ? 16 : nextD === 2560 ? 20 : 24;
                        onChangeConfig({ ...config, dModel: nextD, nHeads: nextHeads, nKvHeads: 4 });
                      }}
                      className="w-full rounded-md border border-[#DDE2E7] bg-white px-3 py-2 font-mono text-xs text-[#111827]"
                    >
                      <option value={2048}>2048 (16 heads × 128)</option>
                      <option value={2560}>2560 (20 heads × 128)</option>
                      <option value={3072}>3072 (24 heads × 128)</option>
                    </select>
                  </label>

                  <label className="block">
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="font-medium text-[#374151]">SwiGLU FFN width (d_ff)</span>
                      <span className="font-mono text-[#111827] tabular-nums">{config.dFf}</span>
                    </div>
                    <input
                      type="range"
                      min={4096}
                      max={10240}
                      step={256}
                      value={config.dFf}
                      onChange={(e) => update('dFf', Number(e.target.value))}
                      className="cad-slider w-full"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-[#374151]">KV heads (GQA)</span>
                      <select
                        value={config.nKvHeads}
                        onChange={(e) => update('nKvHeads', Number(e.target.value))}
                        className="w-full rounded-md border border-[#DDE2E7] bg-white px-3 py-2 font-mono text-xs text-[#111827]"
                      >
                        {[2, 4, 5, 8]
                          .filter((kv) => config.nHeads % kv === 0)
                          .map((kv) => (
                            <option key={kv} value={kv}>
                              {kv} ({config.nHeads / kv}:1)
                            </option>
                          ))}
                      </select>
                    </label>

                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-[#374151]">Precision</span>
                      <select
                        value={config.precision}
                        onChange={(e) => update('precision', e.target.value as TrainingPrecision)}
                        className="w-full rounded-md border border-[#DDE2E7] bg-white px-3 py-2 font-mono text-xs text-[#111827]"
                      >
                        <option value="bf16">BF16</option>
                        <option value="fp16">FP16</option>
                        <option value="fp8">FP8 (H100)</option>
                      </select>
                    </label>
                  </div>

                  <label className="flex items-center justify-between pt-1 text-xs text-[#374151]">
                    <span>Tie input &amp; LM head embeddings</span>
                    <input
                      type="checkbox"
                      checked={config.tieWordEmbeddings}
                      onChange={(e) => update('tieWordEmbeddings', e.target.checked)}
                      className="h-4 w-4 accent-[#1D4ED8]"
                    />
                  </label>
                </div>
              </div>

              <div className="space-y-6 lg:col-span-7">
                <div className="rounded-md border border-[#DDE2E7] bg-white p-6">
                  <h2 className="font-display text-lg font-semibold text-[#111827]">
                    Parameter Allocation
                  </h2>
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#E2E6EA] text-[#64748B]">
                          <th className="pb-2 font-medium">Component</th>
                          <th className="pb-2 text-right font-medium">Count</th>
                          <th className="pb-2 text-right font-medium">Share</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9] font-mono tabular-nums text-[#111827]">
                        <tr>
                          <td className="py-2 font-sans text-[#374151]">
                            Token embedding ({config.vocabSize.toLocaleString()} × {config.dModel})
                          </td>
                          <td className="py-2 text-right">{params.tokenEmbedding.toLocaleString('en-US')}</td>
                          <td className="py-2 text-right text-[#64748B]">
                            {((params.tokenEmbedding / params.totalParams) * 100).toFixed(1)}%
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2 font-sans text-[#374151]">
                            Attention projections + QK-Norm (×{config.nLayers})
                          </td>
                          <td className="py-2 text-right">
                            {(params.attentionPerLayer * config.nLayers).toLocaleString('en-US')}
                          </td>
                          <td className="py-2 text-right text-[#64748B]">
                            {(((params.attentionPerLayer * config.nLayers) / params.totalParams) * 100).toFixed(1)}%
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2 font-sans text-[#374151]">
                            SwiGLU MLP layers (×{config.nLayers})
                          </td>
                          <td className="py-2 text-right">
                            {(params.mlpPerLayer * config.nLayers).toLocaleString('en-US')}
                          </td>
                          <td className="py-2 text-right text-[#64748B]">
                            {(((params.mlpPerLayer * config.nLayers) / params.totalParams) * 100).toFixed(1)}%
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2 font-sans text-[#374151]">
                            RMSNorm weights (all blocks + final)
                          </td>
                          <td className="py-2 text-right">
                            {(params.layerNormPerLayer * config.nLayers + params.finalNorm).toLocaleString('en-US')}
                          </td>
                          <td className="py-2 text-right text-[#64748B]">
                            {(
                              ((params.layerNormPerLayer * config.nLayers + params.finalNorm) / params.totalParams) *
                              100
                            ).toFixed(2)}%
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2 font-sans text-[#374151]">
                            LM Head projection {config.tieWordEmbeddings ? '(tied)' : '(untied)'}
                          </td>
                          <td className="py-2 text-right">{params.lmHead.toLocaleString('en-US')}</td>
                          <td className="py-2 text-right text-[#64748B]">
                            {((params.lmHead / params.totalParams) * 100).toFixed(1)}%
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="rounded-md border border-[#DDE2E7] bg-white p-6">
                  <h2 className="font-display text-lg font-semibold text-[#111827]">
                    Pre-Training Duration Estimates
                  </h2>
                  <p className="mt-1 text-xs text-[#64748B]">
                    Computed for {(params.totalFlopsChinchilla / 1e21).toFixed(2)}×10²¹ FLOPs at{' '}
                    {Math.round(schedules[0].effectiveMfu * 100)}% MFU.
                  </p>
                  <div className="mt-4 divide-y divide-[#F1F5F9]">
                    {schedules.map((s) => (
                      <div key={s.label} className="flex items-center justify-between py-2.5 text-sm">
                        <span className="font-medium text-[#111827]">{s.label}</span>
                        <span className="font-mono text-xs text-[#4B5563] tabular-nums">
                          ~{s.estimatedDays.toFixed(1)} days wall-clock
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* 4-Stage Zero-Mistake Training Pipeline */}
            <section className="rounded-md border border-[#DDE2E7] bg-white p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-lg font-semibold text-[#111827]">
                  4-Stage Zero-Mistake Training Pipeline
                </h2>
                <span className="font-mono text-xs text-[#64748B]">
                  Random Init → 18-Rule Verified AutoCAD Output
                </span>
              </div>
              <div className="mt-4 divide-y divide-[#F1F5F9]">
                {PIPELINE_STAGES.map((item) => (
                  <div
                    key={item.stage}
                    className="grid grid-cols-1 gap-2 py-3.5 md:grid-cols-12 md:items-baseline"
                  >
                    <div className="font-mono text-xs font-medium text-[#1D4ED8] md:col-span-2">
                      {item.stage}
                    </div>
                    <div className="md:col-span-3">
                      <p className="text-sm font-medium text-[#111827]">{item.name}</p>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveFile(item.script);
                          setActiveTab('pytorch');
                        }}
                        className="mt-0.5 inline-flex items-center gap-1 font-mono text-xs text-[#4B5563] underline-offset-2 hover:text-[#1D4ED8] hover:underline"
                      >
                        {item.script}
                        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                    <p className="text-xs leading-relaxed text-[#4B5563] md:col-span-7">
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: SYNTHETIC SFT & DPO DATASET GENERATOR */}
        {activeTab === 'dataset' && (
          <div className="space-y-6">
            <section className="flex flex-wrap items-end justify-between gap-4 rounded-md border border-[#DDE2E7] bg-white p-5">
              <div className="flex flex-wrap items-end gap-4">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-[#374151]">Batch size</span>
                  <select
                    value={batchSize}
                    onChange={(e) => setBatchSize(Number(e.target.value) as 10 | 25 | 50 | 100)}
                    className="rounded-md border border-[#DDE2E7] bg-white px-3 py-2 font-mono text-xs text-[#111827]"
                  >
                    <option value={10}>10 verified homes</option>
                    <option value={25}>25 verified homes</option>
                    <option value={50}>50 verified homes</option>
                    <option value={100}>100 verified homes</option>
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-[#374151]">PRNG seed</span>
                  <input
                    type="number"
                    min={1}
                    max={999999}
                    value={seed}
                    onChange={(e) => setSeed(Math.max(1, Number(e.target.value) || 1))}
                    className="w-28 rounded-md border border-[#DDE2E7] bg-white px-3 py-2 font-mono text-xs text-[#111827]"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setSeed((s) => s + 1)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#DDE2E7] bg-white px-3 py-2 text-xs font-medium text-[#111827] hover:bg-[#F6F7F8]"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  New Seed
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadSftJsonl}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#DDE2E7] bg-white px-3 py-2 text-xs font-medium text-[#111827] hover:bg-[#F6F7F8]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Export SFT (.jsonl)
                </button>
                <button
                  type="button"
                  onClick={handleDownloadDpoJsonl}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-[#1D4ED8] px-3 py-2 text-xs font-medium text-white hover:bg-[#1E40AF]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Export DPO Pairs (.jsonl)
                </button>
              </div>
            </section>

            {/* Batch Quality Summary */}
            <section className="grid grid-cols-2 gap-6 border-b border-[#DDE2E7] pb-5 lg:grid-cols-4">
              <div>
                <p className="text-xs text-[#64748B]">Verified SFT Samples</p>
                <p className="mt-1 font-mono text-2xl font-medium text-[#111827] tabular-nums">
                  {datasetBatch.acceptedCount}/{datasetBatch.attemptedCount}
                </p>
                <p className="mt-0.5 text-xs text-[#15803D]">
                  100% pass 18/18 code &amp; DXF checks
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Rejected Candidates</p>
                <p className="mt-1 font-mono text-2xl font-medium text-[#111827] tabular-nums">
                  {datasetBatch.rejectedCount}
                </p>
                <p className="mt-0.5 text-xs text-[#64748B]">dropped by verifier gate</p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Paired DPO Faults</p>
                <p className="mt-1 font-mono text-2xl font-medium text-[#111827] tabular-nums">
                  {datasetBatch.dpoPairs.length}
                </p>
                <p className="mt-0.5 text-xs text-[#64748B]">chosen vs defect-injected</p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Mean GRPO Reward</p>
                <p className="mt-1 font-mono text-2xl font-medium text-[#111827] tabular-nums">
                  {meanReward.toFixed(3)}
                </p>
                <p className="mt-0.5 text-xs text-[#64748B]">target reward = 1.000</p>
              </div>
            </section>

            {/* Distribution Row */}
            <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div className="rounded-md border border-[#DDE2E7] bg-white p-5">
                <h2 className="font-display text-sm font-semibold text-[#111827]">
                  Roof Typology Balance
                </h2>
                <div className="mt-3 space-y-2.5">
                  {(['flat', 'gable', 'hip', 'shed'] as const).map((r) => {
                    const count = datasetBatch.roofDistribution[r];
                    const pct = datasetBatch.acceptedCount > 0 ? (count / datasetBatch.acceptedCount) * 100 : 0;
                    return (
                      <div key={r} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="capitalize text-[#374151]">{r}</span>
                          <span className="font-mono text-[#64748B] tabular-nums">
                            {count} ({pct.toFixed(0)}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                          <div className="h-full bg-[#1D4ED8]" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-md border border-[#DDE2E7] bg-white p-5">
                <h2 className="font-display text-sm font-semibold text-[#111827]">
                  Story Count Distribution
                </h2>
                <div className="mt-3 space-y-2.5">
                  {([1, 2, 3] as const).map((s) => {
                    const count = datasetBatch.storyDistribution[s];
                    const pct = datasetBatch.acceptedCount > 0 ? (count / datasetBatch.acceptedCount) * 100 : 0;
                    return (
                      <div key={s} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-[#374151]">
                            {s} {s === 1 ? 'Story' : 'Stories'}
                          </span>
                          <span className="font-mono text-[#64748B] tabular-nums">
                            {count} ({pct.toFixed(0)}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                          <div className="h-full bg-[#0F766E]" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Verified SFT Sample Table */}
            <section className="overflow-hidden rounded-md border border-[#DDE2E7] bg-white">
              <div className="flex items-center justify-between border-b border-[#DDE2E7] px-5 py-3.5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  Generated SFT Samples
                </h2>
                <span className="text-xs text-[#64748B]">
                  Click any row action to inspect the geometry in 3D Studio
                </span>
              </div>
              <div className="max-h-[340px] overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[#F8FAFC] text-[#64748B]">
                    <tr className="border-b border-[#DDE2E7]">
                      <th className="px-4 py-2.5 font-medium">ID</th>
                      <th className="px-4 py-2.5 font-medium">Prompt</th>
                      <th className="px-4 py-2.5 text-right font-medium">Area</th>
                      <th className="px-4 py-2.5 text-right font-medium">Tokens</th>
                      <th className="px-4 py-2.5 text-right font-medium">Checks</th>
                      <th className="px-4 py-2.5 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {datasetBatch.samples.slice(0, 20).map((s) => (
                      <tr key={s.spec.id} className="hover:bg-[#F8FAFC]">
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[#4B5563]">
                          #{s.index}
                        </td>
                        <td className="max-w-md px-4 py-2.5 text-[#111827]">{s.prompt}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-[#374151]">
                          {s.totalAreaM2.toFixed(0)} m²
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-[#374151]">
                          {s.tokenCount}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-[#15803D]">
                          {s.passCount}/{s.totalChecks}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => onLoadSpec(s.spec)}
                            className="inline-flex items-center gap-1 rounded border border-[#DDE2E7] bg-white px-2.5 py-1 text-xs font-medium text-[#1D4ED8] hover:bg-[#EDF2FF]"
                          >
                            Load in 3D
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* DPO Contrastive Preference Pairs */}
            <section className="overflow-hidden rounded-md border border-[#DDE2E7] bg-white">
              <div className="border-b border-[#DDE2E7] px-5 py-3.5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  Contrastive DPO Preference Pairs
                </h2>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  Teaches the 2B model explicitly what failing designs look like by pairing valid completions against code-violating mutations.
                </p>
              </div>
              <div className="divide-y divide-[#F1F5F9]">
                {datasetBatch.dpoPairs.slice(0, 6).map((pair) => (
                  <div key={pair.id} className="grid grid-cols-1 gap-3 px-5 py-4 md:grid-cols-12 md:items-center">
                    <div className="md:col-span-5">
                      <p className="font-mono text-[11px] text-[#64748B]">{pair.id}</p>
                      <p className="mt-0.5 text-xs text-[#111827]">{pair.prompt}</p>
                    </div>
                    <div className="md:col-span-5">
                      <p className="text-[11px] font-medium text-[#B91C1C]">
                        Rejected defects: {pair.injectedFaults.join(' · ')}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-[#4B5563] tabular-nums">
                        chosen reward {pair.chosenReward.toFixed(3)} vs rejected {pair.rejectedReward.toFixed(3)}
                      </p>
                    </div>
                    <div className="flex items-center justify-start gap-2 md:col-span-2 md:justify-end">
                      <button
                        type="button"
                        onClick={() => onLoadSpec(pair.rejectedSpec)}
                        className="rounded border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2]"
                      >
                        Inspect Fault
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* TAB 3: GRAMMAR-CONSTRAINED DECODING SIMULATOR */}
        {activeTab === 'grammar' && (
          <div className="space-y-6">
            <section className="rounded-md border border-[#DDE2E7] bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#111827]">
                    Finite-State Grammar Mask Simulator
                  </h2>
                  <p className="mt-0.5 text-xs text-[#64748B]">
                    Active building: {building.spec.name} ({building.spec.widthM.toFixed(1)}×{building.spec.depthM.toFixed(1)}m · {building.spec.roofStyle}). Illegal tokens receive logit = −∞ before sampling.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={clampedStepIdx === 0}
                    onClick={() => setSelectedGrammarStep((i) => Math.max(0, i - 1))}
                    aria-label="Previous decoding step"
                    className="inline-flex items-center gap-1 rounded border border-[#DDE2E7] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111827] disabled:cursor-not-allowed disabled:opacity-40 hover:bg-[#F6F7F8]"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Prev
                  </button>
                  <span className="px-2 font-mono text-xs text-[#4B5563] tabular-nums">
                    Step {clampedStepIdx + 1}/{grammarTrace.length}
                  </span>
                  <button
                    type="button"
                    disabled={clampedStepIdx >= grammarTrace.length - 1}
                    onClick={() => setSelectedGrammarStep((i) => Math.min(grammarTrace.length - 1, i + 1))}
                    aria-label="Next decoding step"
                    className="inline-flex items-center gap-1 rounded border border-[#DDE2E7] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111827] disabled:cursor-not-allowed disabled:opacity-40 hover:bg-[#F6F7F8]"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Step Sequence Rail */}
              <div className="mt-5 flex flex-wrap gap-1.5 border-y border-[#E2E8F0] py-3">
                {grammarTrace.map((step, idx) => (
                  <button
                    key={step.step}
                    type="button"
                    onClick={() => setSelectedGrammarStep(idx)}
                    className={`rounded border px-2.5 py-1.5 font-mono text-xs transition-colors ${
                      idx === clampedStepIdx
                        ? 'border-[#1D4ED8] bg-[#EDF2FF] font-semibold text-[#1D4ED8]'
                        : idx < clampedStepIdx
                          ? 'border-[#CBD5E1] bg-[#F8FAFC] text-[#111827]'
                          : 'border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#111827]'
                    }`}
                  >
                    {step.step}. {step.emittedToken}
                  </button>
                ))}
              </div>

              {/* Selected Step Inspection */}
              <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-3">
                <div className="rounded border border-[#DDE2E7] bg-[#F8FAFC] p-4">
                  <p className="text-[11px] font-medium text-[#64748B]">Decoder State</p>
                  <p className="mt-1 font-mono text-sm font-semibold text-[#111827]">
                    {activeGrammarStep.state}
                  </p>
                  <p className="mt-3 text-[11px] font-medium text-[#64748B]">Emitted Token</p>
                  <p className={`mt-1 font-mono text-base font-semibold ${TOKEN_COLORS[activeGrammarStep.tokenKind]}`}>
                    {activeGrammarStep.emittedToken}
                  </p>
                  <p className="mt-3 text-xs leading-relaxed text-[#4B5563]">
                    {activeGrammarStep.invariantReason}
                  </p>
                </div>

                <div className="rounded border border-[#BBF7D0] bg-[#F0FDF4] p-4">
                  <p className="text-[11px] font-semibold text-[#166534]">
                    Allowed Token Families (Valid Logits)
                  </p>
                  <ul className="mt-2.5 space-y-1.5 font-mono text-xs text-[#14532D]">
                    {activeGrammarStep.allowedFamilies.map((f) => (
                      <li key={f}>✓ {f}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded border border-[#FECACA] bg-[#FEF2F2] p-4">
                  <p className="text-[11px] font-semibold text-[#991B1B]">
                    Masked Out (logit = −∞)
                  </p>
                  <ul className="mt-2.5 space-y-1.5 font-mono text-xs text-[#7F1D1D]">
                    {activeGrammarStep.maskedFamilies.map((f) => (
                      <li key={f}>× {f}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>

            <section className="rounded-md border border-[#DDE2E7] bg-white p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#111827]">
                    Live Serialized CAD Token Stream
                  </h2>
                  <p className="mt-0.5 text-xs text-[#64748B]">
                    Serialized from {building.spec.name} · {tokenStream.length} tokens · 1 mm quantized coordinate bins
                  </p>
                </div>
                <p className="font-mono text-xs text-[#64748B]">
                  Struct · Opcode · Layer · Room · Coord
                </p>
              </div>
              <div className="mt-4 max-h-60 overflow-y-auto rounded border border-[#E2E6EA] bg-[#F8FAFC] p-4 font-mono text-xs leading-6">
                <div className="flex flex-wrap gap-x-2.5 gap-y-1">
                  {tokenStream.map((tok, i) => (
                    <span
                      key={`${tok.id}-${i}`}
                      className={TOKEN_COLORS[tok.kind]}
                      title={`Token ID ${tok.id} (${tok.kind})`}
                    >
                      {tok.text}
                    </span>
                  ))}
                </div>
              </div>
            </section>
          </div>
        )}

        {/* TAB 4: 10-FILE PYTORCH TRAINING KIT */}
        {activeTab === 'pytorch' && (
          <section className="overflow-hidden rounded-md border border-[#DDE2E7] bg-white">
            <div className="flex flex-col gap-2 border-b border-[#DDE2E7] bg-[#F8FAFC] px-4 py-2.5 lg:flex-row lg:items-center lg:justify-between">
              <div
                className="flex min-w-0 items-center gap-1 overflow-x-auto"
                role="tablist"
                aria-label="PyTorch repository files"
              >
                {repoFiles.map((file) => (
                  <button
                    key={file.path}
                    type="button"
                    role="tab"
                    aria-selected={activeFile === file.path}
                    onClick={() => setActiveFile(file.path)}
                    className={`shrink-0 whitespace-nowrap rounded px-2.5 py-1.5 font-mono text-xs font-medium transition-colors ${
                      activeFile === file.path
                        ? 'bg-white text-[#1D4ED8] shadow-xs'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    {file.path}
                  </button>
                ))}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyFile}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded border border-[#DDE2E7] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F6F7F8]"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadFile}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded border border-[#DDE2E7] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F6F7F8]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Save File
                </button>
              </div>
            </div>
            <div className="border-b border-[#F1F5F9] px-5 py-2.5 text-xs text-[#64748B]">
              {currentFile.description}
            </div>
            <pre className="max-h-[540px] overflow-auto bg-[#0F172A] p-5 font-mono text-xs leading-relaxed text-[#E2E8F0]">
              <code>{currentFile.content}</code>
            </pre>
          </section>
        )}
      </div>
    </div>
  );
}
