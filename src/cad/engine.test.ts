import test from 'node:test';
import assert from 'node:assert/strict';
import { generateBuilding } from './engine';
import { BUILDING_PRESETS, parseSpecFromPrompt } from './presets';
import { autoFixBuildingSpec, computeVerifiableReward, verifyBuilding } from './verifier';
import { exportBuildingToDxf } from './dxfExporter';

test('all 4 architectural presets pass all 18 IRC, MEP, structural & DXF checks', () => {
  for (const preset of BUILDING_PRESETS) {
    const building = generateBuilding(preset);
    const report = verifyBuilding(building);
    assert.equal(report.checks.length, 18, `expected 18 checks for ${preset.name}`);
    assert.equal(
      report.isValidForExport,
      true,
      `preset ${preset.name} failed: ${report.checks
        .filter((c) => c.severity === 'error')
        .map((c) => `${c.code}: ${c.message}`)
        .join('; ')}`
    );
    assert.equal(report.errorCount, 0);
    assert.equal(computeVerifiableReward(report), 1);
  }
});

test('verifier catches egress, ceiling, glazing, stair, and wall violations and auto-fix repairs them', () => {
  const brokenSpec = {
    ...BUILDING_PRESETS[0],
    entryDoorWidthM: 0.65,
    ceilingHeightM: 2.0,
    windowRatio: 0.04,
    exteriorWallThicknessM: 0.1,
    stairRiserOverrideMm: 225,
    roofPitchDeg: 0.5,
  };
  const brokenBuilding = generateBuilding(brokenSpec);
  const brokenReport = verifyBuilding(brokenBuilding);
  assert.equal(brokenReport.isValidForExport, false);
  assert.ok(brokenReport.errorCount >= 4, `expected >=4 errors, got ${brokenReport.errorCount}`);
  assert.ok(
    computeVerifiableReward(brokenReport) < 0.5,
    `expected reward < 0.5, got ${computeVerifiableReward(brokenReport)}`
  );

  const fixedSpec = autoFixBuildingSpec(brokenSpec);
  const fixedBuilding = generateBuilding(fixedSpec);
  const fixedReport = verifyBuilding(fixedBuilding);
  assert.equal(fixedReport.isValidForExport, true);
  assert.equal(fixedReport.errorCount, 0);
  assert.equal(computeVerifiableReward(fixedReport), 1);
});

test('AutoCAD DXF exporter produces valid AC1024 structure with architectural layers', () => {
  const building = generateBuilding(BUILDING_PRESETS[1]);
  const { content, stats } = exportBuildingToDxf(building);
  assert.ok(content.includes('AC1024'), 'missing AutoCAD R2010 header');
  assert.ok(content.includes('A-WALL-EXTR'), 'missing exterior wall layer');
  assert.ok(content.includes('A-ROOF'), 'missing roof layer');
  assert.ok(content.includes('A-DOOR'), 'missing door layer');
  assert.ok(content.includes('A-GLAZ'), 'missing glazing layer');
  assert.ok(content.includes('3DFACE'), 'missing 3DFACE geometry');
  assert.ok(content.trimEnd().endsWith('EOF'), 'DXF must end with EOF');

  const sectionCount = (content.match(/^SECTION$/gm) || []).length;
  const endsecCount = (content.match(/^ENDSEC$/gm) || []).length;
  assert.equal(sectionCount, endsecCount, 'balanced SECTION / ENDSEC markers');
  assert.ok(stats.totalLines > 400);
});

test('deterministic prompt parser extracts stories, dimensions, roof, garage, and palette', () => {
  const { spec } = parseSpecFromPrompt(
    '3 story hip roof house 16x11m without garage with warm cedar finish',
    BUILDING_PRESETS[0]
  );
  assert.equal(spec.stories, 3);
  assert.equal(spec.roofStyle, 'hip');
  assert.equal(spec.widthM, 16);
  assert.equal(spec.depthM, 11);
  assert.equal(spec.hasGarage, false);
  assert.equal(spec.finishId, 'cedar');
  const report = verifyBuilding(generateBuilding(spec));
  assert.equal(report.isValidForExport, true);
});
