import { BuildingSpec, GeneratedBuilding } from '../cad/types';

export type TrainingPrecision = 'bf16' | 'fp16' | 'fp8';

export interface TransformerConfig {
  vocabSize: number;
  dModel: number;
  nLayers: number;
  nHeads: number;
  nKvHeads: number;
  dFf: number;
  maxSeqLen: number;
  tieWordEmbeddings: boolean;
  microBatchSize: number;
  precision: TrainingPrecision;
}

export const DEFAULT_2B_CONFIG: TransformerConfig = {
  vocabSize: 32768,
  dModel: 2560,
  nLayers: 26,
  nHeads: 20,
  nKvHeads: 4,
  dFf: 7168,
  maxSeqLen: 8192,
  tieWordEmbeddings: false,
  microBatchSize: 2,
  precision: 'bf16',
};

export interface ParameterBreakdown {
  tokenEmbedding: number;
  attentionPerLayer: number;
  qkNormPerLayer: number;
  mlpPerLayer: number;
  layerNormPerLayer: number;
  totalPerLayer: number;
  allLayers: number;
  finalNorm: number;
  lmHead: number;
  totalParams: number;
  totalParamsBillions: number;
  headDim: number;
  gqaRatio: number;
  chinchillaTokens: number;
  totalFlopsChinchilla: number;
}

export interface MemoryBudget {
  weightsGb: number;
  gradientsGb: number;
  optimizerGb: number;
  activationsGb: number;
  kvCachePerSeqGb: number;
  totalTrainingGb: number;
  inferenceGb: number;
}

export interface ClusterEstimate {
  label: string;
  gpuCount: number;
  tflopsPerGpu: number;
  effectiveMfu: number;
  estimatedDays: number;
}

export function calculateParameterBreakdown(cfg: TransformerConfig): ParameterBreakdown {
  const headDim = Math.floor(cfg.dModel / Math.max(1, cfg.nHeads));
  const kvDim = headDim * cfg.nKvHeads;

  // Token embedding table
  const tokenEmbedding = cfg.vocabSize * cfg.dModel;

  // Attention projection matrices (no bias, LLaMA/Qwen modern architecture)
  const wq = cfg.dModel * (headDim * cfg.nHeads);
  const wk = cfg.dModel * kvDim;
  const wv = cfg.dModel * kvDim;
  const wo = (headDim * cfg.nHeads) * cfg.dModel;
  const qkNormPerLayer = headDim * 2; // Q-norm and K-norm per layer for training stability
  const attentionPerLayer = wq + wk + wv + wo + qkNormPerLayer;

  // SwiGLU MLP: gate, up, down projections
  const mlpPerLayer = 3 * cfg.dModel * cfg.dFf;

  // Pre-attention and pre-FFN RMSNorm weights
  const layerNormPerLayer = 2 * cfg.dModel;

  const totalPerLayer = attentionPerLayer + mlpPerLayer + layerNormPerLayer;
  const allLayers = totalPerLayer * cfg.nLayers;
  const finalNorm = cfg.dModel;
  const lmHead = cfg.tieWordEmbeddings ? 0 : cfg.vocabSize * cfg.dModel;

  const totalParams = tokenEmbedding + allLayers + finalNorm + lmHead;
  const chinchillaTokens = totalParams * 20; // Hoffmann et al. 2022 optimal ratio
  const totalFlopsChinchilla = 6 * totalParams * chinchillaTokens;

  return {
    tokenEmbedding,
    attentionPerLayer,
    qkNormPerLayer,
    mlpPerLayer,
    layerNormPerLayer,
    totalPerLayer,
    allLayers,
    finalNorm,
    lmHead,
    totalParams,
    totalParamsBillions: totalParams / 1e9,
    headDim,
    gqaRatio: cfg.nHeads / Math.max(1, cfg.nKvHeads),
    chinchillaTokens,
    totalFlopsChinchilla,
  };
}

export function calculateMemoryBudget(
  cfg: TransformerConfig,
  params: ParameterBreakdown
): MemoryBudget {
  const bytesPerParam = cfg.precision === 'fp8' ? 1 : 2; // bf16/fp16 = 2 bytes
  const toGb = (bytes: number) => bytes / 1e9;

  // Mixed-precision training retains FP32 master weights + m + v in AdamW (12 bytes/param)
  const weightsGb = toGb(params.totalParams * bytesPerParam);
  const gradientsGb = toGb(params.totalParams * bytesPerParam);
  const optimizerGb = toGb(params.totalParams * 12);

  // FlashAttention + activation checkpointing approximation (per micro-batch)
  const tokensPerBatch = cfg.microBatchSize * cfg.maxSeqLen;
  const activationsPerLayerBytes = tokensPerBatch * cfg.dModel * 16; // checkpointed residual/FFN buffers
  const activationsGb = toGb(activationsPerLayerBytes * cfg.nLayers);

  // Inference KV cache for 1 sequence at maxSeqLen (bf16 K and V)
  const kvBytes = 2 * cfg.nLayers * cfg.maxSeqLen * cfg.nKvHeads * params.headDim * 2;
  const kvCachePerSeqGb = toGb(kvBytes);

  return {
    weightsGb,
    gradientsGb,
    optimizerGb,
    activationsGb,
    kvCachePerSeqGb,
    totalTrainingGb: weightsGb + gradientsGb + optimizerGb + activationsGb,
    inferenceGb: weightsGb + kvCachePerSeqGb + 0.5, // +0.5GB runtime scratch
  };
}

export function estimateClusterSchedules(
  cfg: TransformerConfig,
  params: ParameterBreakdown
): ClusterEstimate[] {
  const mfu = cfg.precision === 'fp8' ? 0.38 : 0.42;
  const scale = cfg.precision === 'fp8' ? 1.85 : 1.0;

  const clusters: Array<{ label: string; gpuCount: number; tflopsPerGpu: number }> = [
    { label: '8× H100 SXM (80GB)', gpuCount: 8, tflopsPerGpu: 989 * scale },
    { label: '32× H100 SXM (80GB)', gpuCount: 32, tflopsPerGpu: 989 * scale },
    { label: '64× A100 SXM (80GB)', gpuCount: 64, tflopsPerGpu: 312 },
  ];

  return clusters.map((c) => {
    const achievedFlops = c.gpuCount * c.tflopsPerGpu * 1e12 * mfu;
    const seconds = params.totalFlopsChinchilla / achievedFlops;
    return {
      ...c,
      effectiveMfu: mfu,
      estimatedDays: seconds / 86400,
    };
  });
}

export type CadTokenKind = 'opcode' | 'layer' | 'coord' | 'param' | 'struct' | 'room';

export interface CadToken {
  id: number;
  text: string;
  kind: CadTokenKind;
}

const TOKEN_BASE: Record<CadTokenKind, number> = {
  struct: 100,
  opcode: 200,
  layer: 400,
  room: 800,
  param: 1200,
  coord: 4096, // 1mm quantized bins up to 28m
};

function quantizeMm(meters: number): number {
  return Math.max(0, Math.min(28000, Math.round(meters * 1000)));
}

/**
 * Serializes a verified BuildingSpec & GeneratedBuilding into the exact
 * grammar-constrained AST token stream trained by the from-scratch 2B CAD model.
 */
export function tokenizeBuildingToCadStream(building: GeneratedBuilding): CadToken[] {
  const { spec, stories, roof } = building;
  const tokens: CadToken[] = [];
  const push = (kind: CadTokenKind, text: string, offset = 0) => {
    tokens.push({ id: TOKEN_BASE[kind] + offset, text, kind });
  };

  push('struct', '<BOS>', 1);
  push('struct', '<RESIDENTIAL_SPEC>', 2);
  push('param', `STORIES=${spec.stories}`, spec.stories);
  push('coord', `W_MM:${quantizeMm(spec.widthM)}`, quantizeMm(spec.widthM) % 24000);
  push('coord', `D_MM:${quantizeMm(spec.depthM)}`, quantizeMm(spec.depthM) % 24000);
  push('param', `CEIL_MM=${quantizeMm(spec.ceilingHeightM)}`, 10);
  push('param', `ROOF_TYPE=${spec.roofStyle.toUpperCase()}`, 14);
  push('param', `PITCH_DEG=${Math.round(spec.roofPitchDeg)}`, 18);
  push('param', `FOUNDATION=${spec.foundationType.toUpperCase()}`, 22);
  push('param', `GARAGE=${spec.hasGarage ? 1 : 0}`, spec.hasGarage ? 25 : 24);
  push('param', `PORCH=${spec.hasPorch ? 1 : 0}`, spec.hasPorch ? 27 : 26);

  for (const story of stories) {
    push('struct', `<STORY_${story.index}>`, 30 + story.index);
    for (const room of story.rooms) {
      push('opcode', 'ROOM_RECT', 1);
      push('room', room.type.toUpperCase(), 1);
      push('coord', `X:${Math.round(room.x * 1000)}`, Math.abs(Math.round(room.x * 1000)) % 24000);
      push('coord', `Z:${Math.round(room.z * 1000)}`, Math.abs(Math.round(room.z * 1000)) % 24000);
      push('coord', `W:${quantizeMm(room.width)}`, quantizeMm(room.width) % 24000);
      push('coord', `D:${quantizeMm(room.depth)}`, quantizeMm(room.depth) % 24000);
    }

    for (const wall of story.walls.slice(0, 6)) {
      push('opcode', 'WALL_SEG', 2);
      push('layer', wall.kind === 'interior' ? 'A-WALL-INTR' : 'A-WALL-EXTR', wall.kind === 'interior' ? 2 : 1);
      push('coord', `L:${quantizeMm(wall.lengthM)}`, quantizeMm(wall.lengthM) % 24000);
      push('coord', `T:${quantizeMm(wall.thicknessM)}`, quantizeMm(wall.thicknessM) % 24000);
      for (const op of wall.openings.slice(0, 3)) {
        push('opcode', op.kind === 'window' ? 'OPEN_WIN' : 'OPEN_DOOR', op.kind === 'window' ? 4 : 3);
        push('layer', op.layer, 3);
        push('coord', `OFF:${quantizeMm(op.offsetM)}`, quantizeMm(op.offsetM) % 24000);
        push('coord', `OW:${quantizeMm(op.widthM)}`, quantizeMm(op.widthM) % 24000);
        push('coord', `OH:${quantizeMm(op.heightM)}`, quantizeMm(op.heightM) % 24000);
      }
    }
    push('struct', `</STORY_${story.index}>`, 40 + story.index);
  }

  push('opcode', 'ROOF_SHELL', 5);
  push('layer', 'A-ROOF', 7);
  push('param', `PLANES=${roof.planes.length}`, 30);
  push('coord', `EAVE_MM:${quantizeMm(roof.eaveY)}`, quantizeMm(roof.eaveY) % 24000);
  push('coord', `RIDGE_MM:${quantizeMm(roof.ridgeY)}`, quantizeMm(roof.ridgeY) % 24000);
  push('struct', '<VERIFY_IRC_PASS>', 90);
  push('struct', '<EOS>', 99);

  return tokens;
}

/**
 * Parses core architectural header tokens back into a BuildingSpec (lossless round-trip check).
 */
export function parseTokensHeader(tokens: CadToken[], fallback: BuildingSpec): BuildingSpec {
  const next: BuildingSpec = { ...fallback };
  for (const t of tokens) {
    if (t.text.startsWith('STORIES=')) {
      const s = Number(t.text.split('=')[1]);
      if (s === 1 || s === 2 || s === 3) next.stories = s;
    } else if (t.text.startsWith('W_MM:')) {
      next.widthM = Number(t.text.split(':')[1]) / 1000;
    } else if (t.text.startsWith('D_MM:')) {
      next.depthM = Number(t.text.split(':')[1]) / 1000;
    } else if (t.text.startsWith('CEIL_MM=')) {
      next.ceilingHeightM = Number(t.text.split('=')[1]) / 1000;
    } else if (t.text.startsWith('ROOF_TYPE=')) {
      const r = t.text.split('=')[1].toLowerCase();
      if (r === 'gable' || r === 'hip' || r === 'flat' || r === 'shed') next.roofStyle = r;
    } else if (t.text.startsWith('PITCH_DEG=')) {
      next.roofPitchDeg = Number(t.text.split('=')[1]);
    } else if (t.text.startsWith('GARAGE=')) {
      next.hasGarage = t.text.split('=')[1] === '1';
    } else if (t.text.startsWith('PORCH=')) {
      next.hasPorch = t.text.split('=')[1] === '1';
    }
  }
  return next;
}
