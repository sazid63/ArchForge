import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateMemoryBudget,
  calculateParameterBreakdown,
  DEFAULT_2B_CONFIG,
  estimateClusterSchedules,
  parseTokensHeader,
  tokenizeBuildingToCadStream,
} from './architecture';
import { generatePyTorchRepo } from './pytorchTemplates';
import { generateBuilding } from '../cad/engine';
import { BUILDING_PRESETS } from '../cad/presets';

test('default 2B config matches exact ~2.008B parameter math', () => {
  const breakdown = calculateParameterBreakdown(DEFAULT_2B_CONFIG);
  assert.equal(breakdown.headDim, 128);
  assert.equal(breakdown.gqaRatio, 5);
  assert.equal(breakdown.totalParams, 2_008_165_376);
  assert.equal(breakdown.chinchillaTokens, breakdown.totalParams * 20);

  const tied = calculateParameterBreakdown({ ...DEFAULT_2B_CONFIG, tieWordEmbeddings: true });
  assert.equal(breakdown.totalParams - tied.totalParams, DEFAULT_2B_CONFIG.vocabSize * DEFAULT_2B_CONFIG.dModel);
});

test('memory budget and cluster estimates scale sensibly', () => {
  const params = calculateParameterBreakdown(DEFAULT_2B_CONFIG);
  const memSmall = calculateMemoryBudget({ ...DEFAULT_2B_CONFIG, microBatchSize: 1 }, params);
  const memLarge = calculateMemoryBudget({ ...DEFAULT_2B_CONFIG, microBatchSize: 4 }, params);
  assert.ok(memLarge.activationsGb > memSmall.activationsGb);
  assert.ok(memSmall.totalTrainingGb > memSmall.inferenceGb);

  const schedules = estimateClusterSchedules(DEFAULT_2B_CONFIG, params);
  assert.equal(schedules.length, 3);
  assert.ok(schedules[0].estimatedDays > schedules[1].estimatedDays);
});

test('CAD AST tokenizer round-trips building header losslessly', () => {
  const original = BUILDING_PRESETS[0];
  const building = generateBuilding(original);
  const tokens = tokenizeBuildingToCadStream(building);
  assert.ok(tokens.length > 40);
  assert.equal(tokens[0].text, '<BOS>');
  assert.equal(tokens[tokens.length - 1].text, '<EOS>');

  const parsed = parseTokensHeader(tokens, BUILDING_PRESETS[3]);
  assert.equal(parsed.stories, original.stories);
  assert.equal(parsed.widthM, original.widthM);
  assert.equal(parsed.depthM, original.depthM);
  assert.equal(parsed.roofStyle, original.roofStyle);
  assert.equal(parsed.hasGarage, original.hasGarage);
  assert.equal(parsed.hasPorch, original.hasPorch);
});

test('PyTorch repo generator emits all 10 runnable files synced to config', () => {
  const files = generatePyTorchRepo(DEFAULT_2B_CONFIG);
  assert.equal(files.length, 10);
  const paths = files.map((f) => f.path);
  for (const expected of [
    'model.py',
    'tokenizer.py',
    'train.py',
    'grpo_train.py',
    'verify_dxf.py',
    'dxf_compiler.py',
    'data_gen.py',
    'eval_suite.py',
    'inference.py',
    'README.md',
  ]) {
    assert.ok(paths.includes(expected), `missing ${expected}`);
  }
  const modelFile = files.find((f) => f.path === 'model.py');
  assert.ok(modelFile);
  assert.ok(modelFile.content.includes('2,008,165,376'));
  assert.ok(modelFile.content.includes('n_layers: int = 26'));
  assert.ok(modelFile.content.includes('class ArchForge2BModel'));
});

test('synthetic dataset generator produces reproducible 100%-verified SFT & DPO batches', async () => {
  const { buildGrammarTrace, formatDatasetAsJsonl, formatDpoPairsAsJsonl, generateSyntheticDataset } =
    await import('./datasetGenerator');

  const batchA = generateSyntheticDataset(12, 2026);
  const batchB = generateSyntheticDataset(12, 2026);
  assert.equal(batchA.acceptedCount, 12);
  assert.equal(batchA.samples.length, 12);
  assert.equal(batchA.samples[0].cadTokens, batchB.samples[0].cadTokens);
  assert.ok(batchA.samples.every((s) => s.passCount === 18 && s.totalChecks === 18 && s.reward === 1));

  assert.ok(batchA.dpoPairs.length >= 4);
  for (const pair of batchA.dpoPairs) {
    assert.equal(pair.chosenReward, 1);
    assert.ok(pair.rejectedReward < pair.chosenReward, `expected rejected < chosen for ${pair.id}`);
    assert.ok(pair.injectedFaults.length >= 1);
  }

  const sftLines = formatDatasetAsJsonl(batchA.samples).split('\n');
  assert.equal(sftLines.length, 12);
  const dpoLines = formatDpoPairsAsJsonl(batchA.dpoPairs).split('\n');
  assert.equal(dpoLines.length, batchA.dpoPairs.length);

  const trace = buildGrammarTrace(14, 10, 'gable');
  assert.equal(trace.length, 8);
  assert.equal(trace[0].emittedToken, '<BOS>');
  assert.equal(trace[1].emittedToken, 'W_MM:14000');
  assert.equal(trace[3].emittedToken, 'ROOF_TYPE=GABLE');
});
