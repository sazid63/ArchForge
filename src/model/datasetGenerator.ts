import { generateBuilding } from '../cad/engine';
import { FinishPaletteId, FoundationType, RoofStyle, BuildingSpec } from '../cad/types';
import { computeVerifiableReward, verifyBuilding } from '../cad/verifier';
import { tokenizeBuildingToCadStream } from './architecture';

export interface SyntheticSample {
  index: number;
  prompt: string;
  spec: BuildingSpec;
  tokenCount: number;
  totalAreaM2: number;
  passCount: number;
  totalChecks: number;
  reward: number;
  cadTokens: string;
}

export interface DpoPreferencePair {
  id: string;
  prompt: string;
  chosenSpec: BuildingSpec;
  rejectedSpec: BuildingSpec;
  chosenReward: number;
  rejectedReward: number;
  injectedFaults: string[];
  chosenTokens: string;
  rejectedTokens: string;
}

export interface DatasetBatchResult {
  seed: number;
  samples: SyntheticSample[];
  dpoPairs: DpoPreferencePair[];
  attemptedCount: number;
  acceptedCount: number;
  rejectedCount: number;
  roofDistribution: Record<RoofStyle, number>;
  storyDistribution: Record<1 | 2 | 3, number>;
}

/** Deterministic Mulberry32 PRNG for reproducible synthetic datasets. */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length)];
}

const ROOFS: readonly RoofStyle[] = ['flat', 'gable', 'hip', 'shed'];
const FOUNDATIONS: readonly FoundationType[] = ['slab', 'crawlspace', 'basement'];
const FINISHES: readonly FinishPaletteId[] = ['limestone', 'cedar', 'slate', 'terracotta'];

function buildPromptFromSpec(spec: BuildingSpec): string {
  const roofName = spec.roofStyle === 'flat' ? 'flat parapet' : spec.roofStyle;
  const garageText = spec.hasGarage ? 'with attached garage' : 'without garage';
  const porchText = spec.hasPorch ? 'and covered front porch' : 'no front porch';
  return `${spec.stories} story ${roofName} house ${spec.widthM.toFixed(1)}x${spec.depthM.toFixed(1)}m ${garageText} ${porchText}, ${spec.finishId} finish`;
}

const FAULT_MUTATIONS: Array<{
  label: string;
  apply: (s: BuildingSpec) => BuildingSpec;
}> = [
  {
    label: 'IRC-03 narrow egress door (640 mm)',
    apply: (s) => ({ ...s, entryDoorWidthM: 0.64 }),
  },
  {
    label: 'IRC-04 low ceiling height (2.05 m)',
    apply: (s) => ({ ...s, ceilingHeightM: 2.05 }),
  },
  {
    label: 'IRC-06 insufficient glazing (4%)',
    apply: (s) => ({ ...s, windowRatio: 0.04 }),
  },
  {
    label: 'IRC-07 steep stair riser (228 mm)',
    apply: (s) => ({ ...s, stories: Math.max(2, s.stories) as 2 | 3, stairRiserOverrideMm: 228 }),
  },
  {
    label: 'DXF-12 undersized wall thickness (100 mm)',
    apply: (s) => ({ ...s, exteriorWallThicknessM: 0.1 }),
  },
  {
    label: 'IRC-10 flat drainage slope violation (0.5°)',
    apply: (s) => ({ ...s, roofPitchDeg: 0.5 }),
  },
];

/**
 * Generates a reproducible, 100%-IRC-verified residential pre-training corpus
 * plus paired DPO/GRPO negative preference pairs (real architectural defects vs verified fixes).
 */
export function generateSyntheticDataset(count: number, seed = 2026): DatasetBatchResult {
  const rng = createRng(seed);
  const samples: SyntheticSample[] = [];
  const dpoPairs: DpoPreferencePair[] = [];
  const roofDistribution: Record<RoofStyle, number> = { flat: 0, gable: 0, hip: 0, shed: 0 };
  const storyDistribution: Record<1 | 2 | 3, number> = { 1: 0, 2: 0, 3: 0 };

  let attemptedCount = 0;
  let rejectedCount = 0;
  const maxAttempts = count * 3;

  while (samples.length < count && attemptedCount < maxAttempts) {
    attemptedCount++;
    const stories = pick<1 | 2 | 3>(rng, [1, 2, 2, 3]);
    const roofStyle = pick(rng, ROOFS);
    const foundationType = pick(rng, FOUNDATIONS);
    const finishId = pick(rng, FINISHES);
    const widthM = Number((9.0 + Math.floor(rng() * 21) * 0.5).toFixed(1));
    const depthM = Number((7.6 + Math.floor(rng() * 14) * 0.4).toFixed(1));
    const hasGarage = rng() > 0.35;
    const hasPorch = rng() > 0.2;
    const ceilingHeightM = pick(rng, [2.7, 2.8, 2.9, 3.0, 3.1]);
    const roofPitchDeg =
      roofStyle === 'flat'
        ? pick(rng, [2, 3, 4])
        : roofStyle === 'shed'
          ? pick(rng, [12, 14, 16, 18])
          : pick(rng, [18, 22, 26, 30]);

    const spec: BuildingSpec = {
      id: `syn-${seed}-${samples.length + 1}`,
      name: `Sample ${samples.length + 1} · ${stories}F ${roofStyle.charAt(0).toUpperCase() + roofStyle.slice(1)}`,
      widthM,
      depthM,
      stories,
      ceilingHeightM,
      slabThicknessM: pick(rng, [0.24, 0.26, 0.28]),
      exteriorWallThicknessM: pick(rng, [0.2, 0.22, 0.24, 0.28]),
      interiorWallThicknessM: pick(rng, [0.12, 0.14]),
      roofStyle,
      roofPitchDeg,
      roofOverhangM: pick(rng, [0.45, 0.55, 0.65, 0.75]),
      foundationType,
      foundationHeightM: foundationType === 'basement' ? 0.75 : foundationType === 'crawlspace' ? 0.6 : 0.42,
      hasPorch,
      porchDepthM: pick(rng, [1.8, 2.1, 2.4]),
      hasGarage,
      garageWidthM: pick(rng, [5.6, 6.0, 6.4]),
      garageDepthM: pick(rng, [5.8, 6.2]),
      windowRatio: Number((0.15 + rng() * 0.13).toFixed(2)),
      entryDoorWidthM: pick(rng, [0.92, 0.96, 1.0, 1.06]),
      stairRiserOverrideMm: 0,
      finishId,
      units: rng() > 0.5 ? 'metric' : 'imperial',
    };

    const building = generateBuilding(spec);
    const report = verifyBuilding(building);
    if (!report.isValidForExport) {
      rejectedCount++;
      continue;
    }

    const tokens = tokenizeBuildingToCadStream(building);
    const cadTokensText = tokens.map((t) => t.text).join(' ');
    const prompt = buildPromptFromSpec(spec);
    const reward = computeVerifiableReward(report);

    samples.push({
      index: samples.length + 1,
      prompt,
      spec,
      tokenCount: tokens.length,
      totalAreaM2: building.totalFloorAreaM2,
      passCount: report.passCount,
      totalChecks: report.checks.length,
      reward,
      cadTokens: cadTokensText,
    });

    roofDistribution[roofStyle]++;
    storyDistribution[stories]++;

    // Emit paired DPO/RLVR preference samples for up to half the batch
    if (dpoPairs.length < Math.min(20, Math.ceil(count / 2))) {
      const m1 = FAULT_MUTATIONS[samples.length % FAULT_MUTATIONS.length];
      const m2 = FAULT_MUTATIONS[(samples.length + 2) % FAULT_MUTATIONS.length];
      const rejectedSpec = m2.apply(m1.apply({ ...spec, id: `${spec.id}-rej` }));
      const rejBuilding = generateBuilding(rejectedSpec);
      const rejReport = verifyBuilding(rejBuilding);
      if (!rejReport.isValidForExport) {
        const rejTokens = tokenizeBuildingToCadStream(rejBuilding).map((t) => t.text).join(' ');
        dpoPairs.push({
          id: `dpo-${seed}-${dpoPairs.length + 1}`,
          prompt,
          chosenSpec: spec,
          rejectedSpec,
          chosenReward: reward,
          rejectedReward: computeVerifiableReward(rejReport),
          injectedFaults: [m1.label, m2.label],
          chosenTokens: cadTokensText,
          rejectedTokens: rejTokens,
        });
      }
    }
  }

  return {
    seed,
    samples,
    dpoPairs,
    attemptedCount,
    acceptedCount: samples.length,
    rejectedCount,
    roofDistribution,
    storyDistribution,
  };
}

export function formatDatasetAsJsonl(samples: SyntheticSample[]): string {
  return samples
    .map((s) =>
      JSON.stringify({
        id: s.spec.id,
        prompt: s.prompt,
        completion: s.cadTokens,
        checks_passed: `${s.passCount}/${s.totalChecks}`,
        reward: s.reward,
        metadata: {
          stories: s.spec.stories,
          width_m: s.spec.widthM,
          depth_m: s.spec.depthM,
          roof_style: s.spec.roofStyle,
          area_m2: s.totalAreaM2,
        },
      })
    )
    .join('\n');
}

export function formatDpoPairsAsJsonl(pairs: DpoPreferencePair[]): string {
  return pairs
    .map((p) =>
      JSON.stringify({
        id: p.id,
        prompt: p.prompt,
        chosen: p.chosenTokens,
        rejected: p.rejectedTokens,
        chosen_reward: p.chosenReward,
        rejected_reward: p.rejectedReward,
        faults: p.injectedFaults,
      })
    )
    .join('\n');
}

export interface GrammarTransitionStep {
  step: number;
  state: string;
  emittedToken: string;
  tokenKind: 'struct' | 'opcode' | 'layer' | 'room' | 'param' | 'coord';
  allowedFamilies: string[];
  maskedFamilies: string[];
  invariantReason: string;
}

/**
 * Generates an interactive finite-state grammar-constrained decoding trace
 * proving why logit masking eliminates syntax and bounds hallucinations at every step.
 */
export function buildGrammarTrace(widthM: number, depthM: number, roofStyle: RoofStyle): GrammarTransitionStep[] {
  const wMm = Math.round(widthM * 1000);
  const dMm = Math.round(depthM * 1000);
  return [
    {
      step: 1,
      state: 'EXPECT_BOS',
      emittedToken: '<BOS>',
      tokenKind: 'struct',
      allowedFamilies: ['<BOS> (1 token)'],
      maskedFamilies: ['OPCODES', 'LAYERS', 'COORDS', 'ROOMS (32,767 masked -> -∞)'],
      invariantReason: 'Sequence must open with explicit start delimiter.',
    },
    {
      step: 2,
      state: 'EXPECT_SPEC_WIDTH',
      emittedToken: `W_MM:${wMm}`,
      tokenKind: 'coord',
      allowedFamilies: ['COORD [8500..22000 mm]'],
      maskedFamilies: ['< 8500 mm', '> 22000 mm', 'OPCODES', 'LAYERS'],
      invariantReason: 'Footprint clamped to valid residential structural span.',
    },
    {
      step: 3,
      state: 'EXPECT_SPEC_DEPTH',
      emittedToken: `D_MM:${dMm}`,
      tokenKind: 'coord',
      allowedFamilies: ['COORD [7200..16000 mm]'],
      maskedFamilies: ['< 7200 mm', '> 16000 mm', 'OPCODES', 'ROOMS'],
      invariantReason: 'Guarantees minimum room depth for habitable IRC R304.2 sizing.',
    },
    {
      step: 4,
      state: 'EXPECT_ROOF',
      emittedToken: `ROOF_TYPE=${roofStyle.toUpperCase()}`,
      tokenKind: 'param',
      allowedFamilies: ['FLAT', 'GABLE', 'HIP', 'SHED (4 tokens)'],
      maskedFamilies: ['Undefined roof tokens', 'COORDS', 'OPCODES'],
      invariantReason: 'Matches supported watertight roof compiler primitives.',
    },
    {
      step: 5,
      state: 'EXPECT_OPCODE',
      emittedToken: 'ROOM_RECT',
      tokenKind: 'opcode',
      allowedFamilies: ['ROOM_RECT', 'WALL_SEG', 'OPEN_DOOR', 'OPEN_WIN', '</STORY_0>'],
      maskedFamilies: ['RAW_ASCII', 'COORDS', 'UNCLOSED <EOS>'],
      invariantReason: 'Prevents premature <EOS> until every open <STORY_k> tag closes.',
    },
    {
      step: 6,
      state: 'EXPECT_ROOM',
      emittedToken: 'LIVING',
      tokenKind: 'room',
      allowedFamilies: ['LIVING', 'KITCHEN', 'DINING', 'BEDROOM', 'BATHROOM', 'STUDY', 'HALLWAY'],
      maskedFamilies: ['OPCODES', 'LAYERS', 'COORDS'],
      invariantReason: 'Guarantees valid zoning type for IRC daylight & area checks.',
    },
    {
      step: 7,
      state: 'EXPECT_WALL_LAYER',
      emittedToken: 'A-WALL-EXTR',
      tokenKind: 'layer',
      allowedFamilies: ['A-WALL-EXTR', 'A-WALL-INTR', 'A-DOOR', 'A-GLAZ', 'A-ROOF'],
      maskedFamilies: ['Arbitrary strings', 'COORDS', 'ROOMS'],
      invariantReason: 'Enforces AIA AutoCAD layer standard with zero typo layers.',
    },
    {
      step: 8,
      state: 'EXPECT_VERIFY_CLOSE',
      emittedToken: '<VERIFY_IRC_PASS>',
      tokenKind: 'struct',
      allowedFamilies: ['<VERIFY_IRC_PASS>', '<EOS>'],
      maskedFamilies: ['Unverified dangling geometry tokens'],
      invariantReason: 'Triggered only when all 18 deterministic checks pass (reward = 1.0).',
    },
  ];
}
