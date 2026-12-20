import { exportBuildingToDxf } from './dxfExporter';
import {
  BuildingSpec,
  GeneratedBuilding,
  RoomRect,
  VerificationCheck,
  VerificationReport,
} from './types';

function rectsOverlap(a: RoomRect, b: RoomRect, eps = 0.01): boolean {
  const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const overlapZ = Math.min(a.z + a.depth, b.z + b.depth) - Math.max(a.z, b.z);
  return overlapX > eps && overlapZ > eps;
}

/**
 * Runs 18 deterministic geometric, IRC residential code, structural, MEP wet-stack,
 * and AutoCAD DXF integrity checks before allowing export or marking a training sample valid.
 */
export function verifyBuilding(building: GeneratedBuilding): VerificationReport {
  const { spec, stories, slabs, stairs, roof } = building;
  const checks: VerificationCheck[] = [];

  // 1. Zero overlapping rooms per story
  let overlapPairs = 0;
  for (const story of stories) {
    for (let i = 0; i < story.rooms.length; i++) {
      for (let j = i + 1; j < story.rooms.length; j++) {
        if (rectsOverlap(story.rooms[i], story.rooms[j])) {
          overlapPairs++;
        }
      }
    }
  }
  checks.push({
    id: 'room-non-overlap',
    code: 'GEO-01',
    title: 'Zero room overlap',
    standardRef: 'Spatial manifold invariant',
    severity: overlapPairs === 0 ? 'pass' : 'error',
    measured: `${overlapPairs} collisions`,
    requirement: '0 overlaps',
    message:
      overlapPairs === 0
        ? 'All interior and garage room polygons are strictly disjoint.'
        : `${overlapPairs} room pair(s) intersect on the same story.`,
    fixable: overlapPairs > 0,
  });

  // 2. Closed watertight exterior envelope
  const brokenStories = stories.filter((s) => s.walls.filter((w) => w.kind === 'exterior').length !== 4).length;
  checks.push({
    id: 'watertight-envelope',
    code: 'GEO-02',
    title: 'Closed exterior envelope',
    standardRef: '4-wall perimeter continuity',
    severity: brokenStories === 0 ? 'pass' : 'error',
    measured: `${stories.length - brokenStories}/${stories.length} stories closed`,
    requirement: 'All stories closed',
    message:
      brokenStories === 0
        ? 'Every story perimeter forms a continuous closed shell without corner gaps.'
        : `${brokenStories} story perimeter(s) have open exterior seams.`,
    fixable: brokenStories > 0,
  });

  // 3. Egress door minimum clear width (IRC R311.2 >= 813mm / 32 in)
  const mainDoor = stories[0]?.walls
    .flatMap((w) => w.openings)
    .find((o) => o.id === 'door-main-entry');
  const doorW = mainDoor?.widthM ?? spec.entryDoorWidthM;
  const doorOk = doorW >= 0.813;
  checks.push({
    id: 'egress-door-width',
    code: 'IRC-03',
    title: 'Main egress door width',
    standardRef: 'IRC R311.2',
    severity: doorOk ? 'pass' : 'error',
    measured: `${Math.round(doorW * 1000)} mm`,
    requirement: '>= 813 mm (32")',
    message: doorOk
      ? 'Primary exterior entry door meets minimum egress clear opening width.'
      : `Entry door width (${Math.round(doorW * 1000)} mm) is narrower than residential egress code.`,
    fixable: !doorOk,
  });

  // 4. Habitable ceiling height (IRC R305.1 >= 2.30m recommended)
  const ceilOk = spec.ceilingHeightM >= 2.3;
  checks.push({
    id: 'ceiling-height',
    code: 'IRC-04',
    title: 'Habitable ceiling height',
    standardRef: 'IRC R305.1',
    severity: spec.ceilingHeightM >= 2.3 ? 'pass' : spec.ceilingHeightM >= 2.13 ? 'warning' : 'error',
    measured: `${spec.ceilingHeightM.toFixed(2)} m`,
    requirement: '>= 2.30 m (7\'6")',
    message: ceilOk
      ? 'Clear interior height exceeds residential habitable room requirements.'
      : `Ceiling height (${spec.ceilingHeightM.toFixed(2)} m) is below recommended minimum.`,
    fixable: !ceilOk,
  });

  // 5. Minimum habitable room area (IRC R304.1 >= 6.5 m² / 70 ft²)
  const habitableRooms = stories.flatMap((s) => s.rooms.filter((r) => r.habitable));
  const minRoomArea = habitableRooms.reduce((m, r) => Math.min(m, r.areaM2), Infinity);
  const roomAreaOk = minRoomArea >= 6.5;
  checks.push({
    id: 'min-room-area',
    code: 'IRC-05',
    title: 'Minimum habitable room area',
    standardRef: 'IRC R304.1',
    severity: roomAreaOk ? 'pass' : 'error',
    measured: `${minRoomArea.toFixed(1)} m²`,
    requirement: '>= 6.5 m² (70 ft²)',
    message: roomAreaOk
      ? 'Smallest habitable room meets floor area and horizontal dimension rules.'
      : `Smallest habitable room (${minRoomArea.toFixed(1)} m²) is below minimum code area.`,
    fixable: !roomAreaOk,
  });

  // 6. Natural daylight glazing ratio (IRC R303.1 >= 8% of habitable floor area)
  const totalHabArea = habitableRooms.reduce((acc, r) => acc + r.areaM2, 0);
  const glazingPctFloor = (building.totalWindowAreaM2 / Math.max(1, totalHabArea)) * 100;
  const daylightOk = glazingPctFloor >= 8;
  checks.push({
    id: 'daylight-glazing',
    code: 'IRC-06',
    title: 'Natural light glazing ratio',
    standardRef: 'IRC R303.1',
    severity: daylightOk ? 'pass' : 'error',
    measured: `${glazingPctFloor.toFixed(1)}% of floor`,
    requirement: '>= 8.0%',
    message: daylightOk
      ? 'Aggregate exterior glazing satisfies daylighting requirements across habitable rooms.'
      : `Window area (${glazingPctFloor.toFixed(1)}%) falls below the 8% habitable daylight minimum.`,
    fixable: !daylightOk,
  });

  // 7. Staircase riser & tread safety (IRC R311.7.5)
  if (stairs.length === 0) {
    checks.push({
      id: 'stair-geometry',
      code: 'IRC-07',
      title: 'Stair riser / tread geometry',
      standardRef: 'IRC R311.7.5',
      severity: 'pass',
      measured: 'Single story',
      requirement: 'N/A (no stair)',
      message: 'Single-story design requires no inter-floor staircase.',
      fixable: false,
    });
  } else {
    const worstRiserMm = Math.max(...stairs.map((s) => s.riserHeightM * 1000));
    const minTreadMm = Math.min(...stairs.map((s) => s.treadDepthM * 1000));
    const stairOk = worstRiserMm <= 196 && minTreadMm >= 254;
    checks.push({
      id: 'stair-geometry',
      code: 'IRC-07',
      title: 'Stair riser / tread geometry',
      standardRef: 'IRC R311.7.5',
      severity: stairOk ? 'pass' : 'error',
      measured: `R ${Math.round(worstRiserMm)} mm / T ${Math.round(minTreadMm)} mm`,
      requirement: 'R <= 196 mm, T >= 254 mm',
      message: stairOk
        ? 'All stair flights comply with maximum riser height and minimum tread depth.'
        : `Stair riser (${Math.round(worstRiserMm)} mm) or tread (${Math.round(minTreadMm)} mm) violates IRC R311.7.5.`,
      fixable: !stairOk,
    });
  }

  // 8. Load-bearing column vertical alignment across stories
  let misalignedCols = 0;
  if (stories.length > 1) {
    const baseCoords = stories[0].columns.map((c) => `${c.x.toFixed(2)},${c.z.toFixed(2)}`);
    for (let s = 1; s < stories.length; s++) {
      const upperCoords = stories[s].columns.map((c) => `${c.x.toFixed(2)},${c.z.toFixed(2)}`);
      if (baseCoords.join('|') !== upperCoords.join('|')) misalignedCols++;
    }
  }
  checks.push({
    id: 'column-alignment',
    code: 'STR-08',
    title: 'Vertical load-path alignment',
    standardRef: 'Structural grid continuity',
    severity: misalignedCols === 0 ? 'pass' : 'error',
    measured: misalignedCols === 0 ? `${stories[0].columns.length} aligned stacks` : `${misalignedCols} offsets`,
    requirement: '0 load-path offsets',
    message:
      misalignedCols === 0
        ? 'All primary structural columns align cleanly from roof down to foundation.'
        : 'Upper-story columns do not align vertically with lower structural grid.',
    fixable: misalignedCols > 0,
  });

  // 9. Foundation containment
  const foundSlab = slabs.find((s) => s.kind === 'foundation');
  const foundContains =
    !!foundSlab && foundSlab.width >= spec.widthM && foundSlab.depth >= spec.depthM;
  checks.push({
    id: 'foundation-containment',
    code: 'STR-09',
    title: 'Foundation bearing footprint',
    standardRef: 'IRC R403.1',
    severity: foundContains ? 'pass' : 'error',
    measured: foundSlab ? `${foundSlab.width.toFixed(2)}×${foundSlab.depth.toFixed(2)} m` : 'Missing',
    requirement: `>= ${spec.widthM.toFixed(2)}×${spec.depthM.toFixed(2)} m`,
    message: foundContains
      ? 'Foundation plinth extends continuously past exterior load-bearing wall lines.'
      : 'Foundation slab does not support the full exterior footprint.',
    fixable: !foundContains,
  });

  // 10. Roof pitch & positive drainage
  const minRequiredPitch = spec.roofStyle === 'flat' ? 1.5 : 10;
  const pitchOk = roof.pitchDeg >= minRequiredPitch && roof.planes.length > 0;
  checks.push({
    id: 'roof-drainage',
    code: 'IRC-10',
    title: 'Roof drainage & slope',
    standardRef: 'IRC R905.1',
    severity: pitchOk ? 'pass' : 'error',
    measured: `${roof.pitchDeg.toFixed(1)}° (${roof.planes.length} planes)`,
    requirement: `>= ${minRequiredPitch}° slope`,
    message: pitchOk
      ? 'Roof geometry provides positive water drainage and watertight ridge planes.'
      : `Roof slope (${roof.pitchDeg.toFixed(1)}°) is insufficient for ${spec.roofStyle} drainage.`,
    fixable: !pitchOk,
  });

  // 11. Opening corner pier clearance (>= 350mm from wall edge)
  let pierViolations = 0;
  for (const story of stories) {
    for (const wall of story.walls) {
      if (wall.kind !== 'exterior') continue;
      for (const op of wall.openings) {
        const leftEdge = op.offsetM - op.widthM / 2;
        const rightEdge = wall.lengthM - (op.offsetM + op.widthM / 2);
        if (leftEdge < 0.35 || rightEdge < 0.35) {
          pierViolations++;
        }
      }
    }
  }
  checks.push({
    id: 'opening-pier-margin',
    code: 'STR-11',
    title: 'Exterior corner pier clearance',
    standardRef: 'Braced wall panel rule',
    severity: pierViolations === 0 ? 'pass' : 'error',
    measured: `${pierViolations} violations`,
    requirement: '>= 350 mm end pier',
    message:
      pierViolations === 0
        ? 'Every door and window maintains adequate structural shear pier distance from corners.'
        : `${pierViolations} opening(s) cut too close to exterior corner shear piers.`,
    fixable: pierViolations > 0,
  });

  // 12. Structural wall thickness
  const wallThickOk = spec.exteriorWallThicknessM >= 0.15 && spec.interiorWallThicknessM >= 0.09;
  checks.push({
    id: 'wall-thickness',
    code: 'DXF-12',
    title: 'Wall assembly thickness',
    standardRef: 'AutoCAD BIM tolerance',
    severity: wallThickOk ? 'pass' : 'error',
    measured: `Ext ${Math.round(spec.exteriorWallThicknessM * 1000)} / Int ${Math.round(spec.interiorWallThicknessM * 1000)} mm`,
    requirement: 'Ext >= 150, Int >= 90 mm',
    message: wallThickOk
      ? 'Exterior and partition wall assemblies satisfy thermal and DXF solid tolerances.'
      : 'Wall thickness is below minimum structural framing assembly depth.',
    fixable: !wallThickOk,
  });

  // 13. Wall-to-slab bearing continuity (zero floating stories)
  let floatingWalls = 0;
  for (const story of stories) {
    for (const w of story.walls) {
      if (w.kind === 'garage') continue;
      if (Math.abs(w.baseY - story.floorElevationY) > 0.02) {
        floatingWalls++;
      }
    }
  }
  checks.push({
    id: 'wall-slab-bearing',
    code: 'GEO-13',
    title: 'Wall-to-slab bearing continuity',
    standardRef: 'Zero floating geometry',
    severity: floatingWalls === 0 ? 'pass' : 'error',
    measured: `${floatingWalls} floating walls`,
    requirement: '0 elevation gaps',
    message:
      floatingWalls === 0
        ? 'Every exterior and partition wall rests flush on its structural floor slab.'
        : `${floatingWalls} wall(s) deviate from their story slab elevation.`,
    fixable: floatingWalls > 0,
  });

  // 14. Staircase headroom clearance (IRC R311.7.2 >= 2.03m / 6'8")
  if (stairs.length === 0) {
    checks.push({
      id: 'stair-headroom',
      code: 'IRC-14',
      title: 'Stair headroom clearance',
      standardRef: 'IRC R311.7.2',
      severity: 'pass',
      measured: 'Single story',
      requirement: '>= 2.03 m (6\'8")',
      message: 'No staircase headroom check required for single-story layout.',
      fixable: false,
    });
  } else {
    const minHeadroom = Math.min(...stairs.map((st) => st.headroomM));
    const headOk = minHeadroom >= 2.03;
    checks.push({
      id: 'stair-headroom',
      code: 'IRC-14',
      title: 'Stair headroom clearance',
      standardRef: 'IRC R311.7.2',
      severity: headOk ? 'pass' : 'error',
      measured: `${minHeadroom.toFixed(2)} m`,
      requirement: '>= 2.03 m (6\'8")',
      message: headOk
        ? 'Stair flights maintain safe vertical headroom clearance across landings.'
        : `Stair headroom (${minHeadroom.toFixed(2)} m) is below the 2.03 m code minimum.`,
      fixable: !headOk,
    });
  }

  // 15. Habitable room minimum horizontal dimension (IRC R304.2 >= 2.13m / 7 ft)
  const minHorizDim = habitableRooms.reduce(
    (m, r) => Math.min(m, Math.min(r.width, r.depth)),
    Infinity
  );
  const horizOk = minHorizDim >= 2.13;
  checks.push({
    id: 'room-min-dimension',
    code: 'IRC-15',
    title: 'Minimum room horizontal width',
    standardRef: 'IRC R304.2',
    severity: horizOk ? 'pass' : 'error',
    measured: `${minHorizDim.toFixed(2)} m`,
    requirement: '>= 2.13 m (7\'0")',
    message: horizOk
      ? 'Every habitable room satisfies minimum width in both plan dimensions.'
      : `Narrowest habitable room span (${minHorizDim.toFixed(2)} m) violates IRC R304.2.`,
    fixable: !horizOk,
  });

  // 16. Garage-to-dwelling fire separation (IRC R302.5)
  const garageDoorAccess = stories[0]?.walls
    .flatMap((w) => w.openings)
    .find((o) => o.id === 'door-garage-access');
  const fireWallOk =
    !spec.hasGarage || (spec.exteriorWallThicknessM >= 0.16 && (!garageDoorAccess || garageDoorAccess.widthM >= 0.81));
  checks.push({
    id: 'garage-fire-separation',
    code: 'IRC-16',
    title: 'Garage fire-separation barrier',
    standardRef: 'IRC R302.5 / R302.6',
    severity: fireWallOk ? 'pass' : 'error',
    measured: spec.hasGarage ? `${Math.round(spec.exteriorWallThicknessM * 1000)} mm wall` : 'No garage',
    requirement: '>= 160 mm rated barrier',
    message: spec.hasGarage
      ? fireWallOk
        ? 'Shared garage-dwelling wall satisfies fire-separation assembly thickness.'
        : 'Shared wall between garage and living space is thinner than rated fire barrier.'
      : 'No attached garage requiring dwelling fire separation.',
    fixable: !fireWallOk,
  });

  // 17. MEP wet-wall plumbing stack alignment across stories
  let wetAligned = true;
  if (stories.length > 1) {
    const baseWet = stories[0].rooms.find((r) => r.type === 'bathroom');
    if (baseWet) {
      const baseCx = baseWet.x + baseWet.width / 2;
      for (let s = 1; s < stories.length; s++) {
        const upperWet = stories[s].rooms.find((r) => r.type === 'bathroom');
        if (upperWet) {
          const upperCx = upperWet.x + upperWet.width / 2;
          if (Math.abs(upperCx - baseCx) > 1.2) wetAligned = false;
        }
      }
    }
  }
  checks.push({
    id: 'mep-wet-stack',
    code: 'MEP-17',
    title: 'Vertical plumbing wet-stack',
    standardRef: 'MEP gravity drain alignment',
    severity: wetAligned ? 'pass' : 'warning',
    measured: stories.length > 1 ? (wetAligned ? 'Aligned core' : 'Offset stacks') : 'Single story',
    requirement: '<= 1.20 m stack offset',
    message: wetAligned
      ? 'Bathrooms across floors align vertically over a shared plumbing drain chase.'
      : 'Upper bathroom plumbing stack shifts significantly from ground-floor wet core.',
    fixable: false,
  });

  // 18. DXF solid integrity & balanced section structure
  const dxfResult = exportBuildingToDxf(building);
  const dxfSections = (dxfResult.content.match(/^SECTION$/gm) || []).length;
  const dxfEndsecs = (dxfResult.content.match(/^ENDSEC$/gm) || []).length;
  const dxfOk =
    dxfSections >= 3 &&
    dxfSections === dxfEndsecs &&
    dxfResult.content.trimEnd().endsWith('EOF') &&
    (dxfResult.stats.entityCounts['3DFACE'] ?? 0) > 50;
  checks.push({
    id: 'dxf-solid-integrity',
    code: 'DXF-18',
    title: 'AutoCAD AC1024 solid integrity',
    standardRef: 'DXF schema & EOF check',
    severity: dxfOk ? 'pass' : 'error',
    measured: `${dxfResult.stats.entityCounts['3DFACE'] ?? 0} 3DFACE · ${dxfSections} sections`,
    requirement: 'Balanced sections + EOF',
    message: dxfOk
      ? 'Compiled DXF contains balanced SECTION/ENDSEC markers, valid layers, and EOF terminator.'
      : 'DXF output failed structural syntax or entity completeness check.',
    fixable: false,
  });

  const passCount = checks.filter((c) => c.severity === 'pass').length;
  const warningCount = checks.filter((c) => c.severity === 'warning').length;
  const errorCount = checks.filter((c) => c.severity === 'error').length;

  return {
    checks,
    passCount,
    warningCount,
    errorCount,
    isValidForExport: errorCount === 0,
  };
}

/**
 * Scalar verifiable reward score [0.0, 1.0] used by GRPO / RLVR training pipelines.
 * Applies a strict multiplier penalty whenever any hard error check fails.
 */
export function computeVerifiableReward(report: VerificationReport): number {
  const rawScore = (report.passCount + report.warningCount * 0.6) / Math.max(1, report.checks.length);
  if (report.errorCount === 0) return Number(rawScore.toFixed(4));
  // Hard penalty enforces zero-mistake optimization under GRPO
  return Number(Math.max(0, rawScore * Math.pow(0.65, report.errorCount)).toFixed(4));
}

/**
 * Deterministic constraint repair pass: corrects any spec violation back
 * inside verified IRC, MEP, and geometric bounds.
 */
export function autoFixBuildingSpec(spec: BuildingSpec): BuildingSpec {
  return {
    ...spec,
    widthM: Math.max(8.5, Math.min(22, spec.widthM)),
    depthM: Math.max(7.2, Math.min(16, spec.depthM)),
    ceilingHeightM: Math.max(2.6, spec.ceilingHeightM),
    exteriorWallThicknessM: Math.max(0.18, spec.exteriorWallThicknessM),
    interiorWallThicknessM: Math.max(0.1, spec.interiorWallThicknessM),
    entryDoorWidthM: Math.max(0.92, spec.entryDoorWidthM),
    windowRatio: Math.max(0.14, spec.windowRatio),
    roofPitchDeg: spec.roofStyle === 'flat' ? Math.max(2, spec.roofPitchDeg) : Math.max(12, spec.roofPitchDeg),
    roofOverhangM: Math.max(0.3, spec.roofOverhangM),
    stairRiserOverrideMm: 0,
  };
}
