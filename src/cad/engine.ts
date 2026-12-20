import {
  BuildingSpec,
  ColumnSpec,
  GeneratedBuilding,
  OpeningSpec,
  RoofPlane,
  RoofSpec,
  RoomRect,
  SlabSpec,
  StairSpec,
  StoryData,
  WallSegment,
  WallSide,
} from './types';

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function makeRoom(
  id: string,
  name: string,
  type: RoomRect['type'],
  story: number,
  x: number,
  z: number,
  width: number,
  depth: number,
  habitable: boolean,
  hasExteriorWall: boolean
): RoomRect {
  const w = Math.max(0.5, round3(width));
  const d = Math.max(0.5, round3(depth));
  return {
    id,
    name,
    type,
    story,
    x: round3(x),
    z: round3(z),
    width: w,
    depth: d,
    areaM2: round3(w * d),
    habitable,
    windowAreaM2: 0,
    hasExteriorWall,
  };
}

function buildStoryRooms(spec: BuildingSpec, storyIndex: number): RoomRect[] {
  const tExt = spec.exteriorWallThicknessM;
  const innerW = spec.widthM - tExt * 2;
  const innerD = spec.depthM - tExt * 2;
  const minX = -innerW / 2;
  const minZ = -innerD / 2;

  const rooms: RoomRect[] = [];

  if (storyIndex === 0) {
    // Ground floor zoning:
    // Front (+Z) zone: Living (west-center), Entry (center-south), Dining (east-south)
    // Back (-Z) zone: Kitchen (east-north), Utility/Bath (center-north), Bedroom/Study (west-north)
    const frontD = innerD * 0.54;
    const backD = innerD - frontD;
    const splitZ = minZ + backD;

    const westW = innerW * 0.36;
    const midW = spec.stories > 1 ? innerW * 0.24 : innerW * 0.26;
    const eastW = innerW - westW - midW;

    // Back row (-Z)
    rooms.push(
      makeRoom(
        `s0-study`,
        spec.stories === 1 ? 'Primary Suite' : 'Study / Guest',
        spec.stories === 1 ? 'primary_suite' : 'study',
        0,
        minX,
        minZ,
        westW,
        backD,
        true,
        true
      )
    );
    rooms.push(
      makeRoom(
        `s0-bath`,
        spec.stories === 1 ? 'Bath & Utility' : 'Powder & Mech',
        'bathroom',
        0,
        minX + westW,
        minZ,
        midW,
        backD * 0.52,
        false,
        true
      )
    );
    rooms.push(
      makeRoom(
        `s0-hall`,
        spec.stories > 1 ? 'Stair Hall' : 'Gallery Hall',
        'hallway',
        0,
        minX + westW,
        minZ + backD * 0.52,
        midW,
        backD * 0.48,
        false,
        false
      )
    );
    rooms.push(
      makeRoom(
        `s0-kitchen`,
        'Kitchen',
        'kitchen',
        0,
        minX + westW + midW,
        minZ,
        eastW,
        backD,
        true,
        true
      )
    );

    // Front row (+Z)
    rooms.push(
      makeRoom(
        `s0-living`,
        'Living Room',
        'living',
        0,
        minX,
        splitZ,
        westW,
        frontD,
        true,
        true
      )
    );
    rooms.push(
      makeRoom(
        `s0-entry`,
        'Entry Foyer',
        'entry',
        0,
        minX + westW,
        splitZ,
        midW,
        frontD,
        false,
        true
      )
    );
    rooms.push(
      makeRoom(
        `s0-dining`,
        'Dining Room',
        'dining',
        0,
        minX + westW + midW,
        splitZ,
        eastW,
        frontD,
        true,
        true
      )
    );
  } else {
    // Upper stories: quiet sleeping layout aligned with load-bearing column grid
    const northD = innerD * 0.5;
    const southD = innerD - northD;
    const splitZ = minZ + northD;

    const westW = innerW * 0.36;
    const midW = innerW * 0.24;
    const eastW = innerW - westW - midW;

    rooms.push(
      makeRoom(
        `s${storyIndex}-primary`,
        storyIndex === 1 ? 'Primary Suite' : 'Studio Suite',
        'primary_suite',
        storyIndex,
        minX,
        minZ,
        westW,
        northD,
        true,
        true
      )
    );
    rooms.push(
      makeRoom(
        `s${storyIndex}-bath`,
        storyIndex === 1 ? 'Shared Bath' : 'Upper Bath',
        'bathroom',
        storyIndex,
        minX + westW,
        minZ,
        midW,
        northD * 0.56,
        false,
        true
      )
    );
    rooms.push(
      makeRoom(
        `s${storyIndex}-landing`,
        'Stair Landing',
        'hallway',
        storyIndex,
        minX + westW,
        minZ + northD * 0.56,
        midW,
        northD * 0.44,
        false,
        false
      )
    );
    rooms.push(
      makeRoom(
        `s${storyIndex}-bed2`,
        storyIndex === 1 ? 'Bedroom 2' : 'Bedroom 4',
        'bedroom',
        storyIndex,
        minX + westW + midW,
        minZ,
        eastW,
        northD,
        true,
        true
      )
    );

    rooms.push(
      makeRoom(
        `s${storyIndex}-lounge`,
        storyIndex === 1 ? 'Family Lounge' : 'Roof Lounge',
        'living',
        storyIndex,
        minX,
        splitZ,
        westW,
        southD,
        true,
        true
      )
    );
    rooms.push(
      makeRoom(
        `s${storyIndex}-hall`,
        'Hallway',
        'hallway',
        storyIndex,
        minX + westW,
        splitZ,
        midW,
        southD,
        false,
        true
      )
    );
    rooms.push(
      makeRoom(
        `s${storyIndex}-bed3`,
        storyIndex === 1 ? 'Bedroom 3' : 'Bedroom 5',
        'bedroom',
        storyIndex,
        minX + westW + midW,
        splitZ,
        eastW,
        southD,
        true,
        true
      )
    );
  }

  return rooms;
}

function createWindowOpeningsForWall(
  wall: WallSegment,
  spec: BuildingSpec,
  count: number,
  targetWinW: number,
  winH: number,
  sillH: number,
  excludeCenterRange?: { start: number; end: number }
): OpeningSpec[] {
  const openings: OpeningSpec[] = [];
  const edgeMargin = Math.max(0.55, spec.exteriorWallThicknessM * 2);
  const usableStart = edgeMargin;
  const usableEnd = wall.lengthM - edgeMargin;
  if (usableEnd - usableStart < 0.7) return openings;

  const clampedWinH = Math.min(winH, Math.max(0.9, wall.heightM - sillH - 0.25));
  const spacing = (usableEnd - usableStart) / count;

  for (let i = 0; i < count; i++) {
    const segStart = usableStart + i * spacing;
    const segEnd = segStart + spacing;
    const center = (segStart + segEnd) / 2;
    const maxAllowedW = Math.max(0.6, spacing - 0.45);
    const width = round3(Math.min(targetWinW, maxAllowedW));

    if (excludeCenterRange) {
      const openMin = center - width / 2 - 0.25;
      const openMax = center + width / 2 + 0.25;
      if (openMax > excludeCenterRange.start && openMin < excludeCenterRange.end) {
        continue;
      }
    }

    if (center - width / 2 >= edgeMargin - 0.05 && center + width / 2 <= wall.lengthM - edgeMargin + 0.05) {
      openings.push({
        id: `${wall.id}-win-${i}`,
        kind: 'window',
        story: wall.story,
        wallId: wall.id,
        offsetM: round3(center),
        widthM: width,
        heightM: round3(clampedWinH),
        sillHeightM: round3(sillH),
        layer: 'A-GLAZ',
      });
    }
  }

  return openings;
}

function buildRoofGeometry(spec: BuildingSpec, eaveY: number): RoofSpec {
  const oh = Math.max(0.15, spec.roofOverhangM);
  const minX = -spec.widthM / 2 - oh;
  const maxX = spec.widthM / 2 + oh;
  const minZ = -spec.depthM / 2 - oh;
  const maxZ = spec.depthM / 2 + oh;
  const roofW = maxX - minX;
  const roofD = maxZ - minZ;

  const effectivePitch = Math.max(1.5, Math.min(45, spec.roofPitchDeg));
  const pitchRad = (effectivePitch * Math.PI) / 180;
  const planes: RoofPlane[] = [];

  if (spec.roofStyle === 'flat') {
    const parapetH = 0.55;
    const slopeRise = Math.min(0.28, roofD * Math.tan(pitchRad));
    planes.push({
      id: 'roof-flat-deck',
      vertices: [
        [minX, eaveY, maxZ],
        [maxX, eaveY, maxZ],
        [maxX, eaveY + slopeRise, minZ],
        [minX, eaveY + slopeRise, minZ],
      ],
    });
    return {
      style: spec.roofStyle,
      eaveY: round3(eaveY),
      ridgeY: round3(eaveY + parapetH),
      pitchDeg: effectivePitch,
      overhangM: oh,
      planes,
      minX: round3(minX),
      maxX: round3(maxX),
      minZ: round3(minZ),
      maxZ: round3(maxZ),
      parapetHeightM: parapetH,
    };
  }

  if (spec.roofStyle === 'shed') {
    const rise = round3(Math.min(4.2, Math.max(0.8, roofD * Math.tan(pitchRad))));
    const ridgeY = round3(eaveY + rise);
    planes.push({
      id: 'roof-shed-main',
      vertices: [
        [minX, eaveY, maxZ],
        [maxX, eaveY, maxZ],
        [maxX, ridgeY, minZ],
        [minX, ridgeY, minZ],
      ],
    });
    return {
      style: spec.roofStyle,
      eaveY: round3(eaveY),
      ridgeY,
      pitchDeg: effectivePitch,
      overhangM: oh,
      planes,
      minX: round3(minX),
      maxX: round3(maxX),
      minZ: round3(minZ),
      maxZ: round3(maxZ),
      parapetHeightM: 0,
    };
  }

  if (spec.roofStyle === 'gable') {
    const rise = round3(Math.min(4.8, (roofD / 2) * Math.tan(pitchRad)));
    const ridgeY = round3(eaveY + rise);
    planes.push({
      id: 'roof-gable-south',
      vertices: [
        [minX, eaveY, maxZ],
        [maxX, eaveY, maxZ],
        [maxX, ridgeY, 0],
        [minX, ridgeY, 0],
      ],
    });
    planes.push({
      id: 'roof-gable-north',
      vertices: [
        [maxX, eaveY, minZ],
        [minX, eaveY, minZ],
        [minX, ridgeY, 0],
        [maxX, ridgeY, 0],
      ],
    });
    return {
      style: spec.roofStyle,
      eaveY: round3(eaveY),
      ridgeY,
      pitchDeg: effectivePitch,
      overhangM: oh,
      planes,
      minX: round3(minX),
      maxX: round3(maxX),
      minZ: round3(minZ),
      maxZ: round3(maxZ),
      parapetHeightM: 0,
    };
  }

  // Hip roof
  const rise = round3(Math.min(4.4, (Math.min(roofW, roofD) / 2) * Math.tan(pitchRad)));
  const ridgeY = round3(eaveY + rise);
  const inset = Math.min(roofW * 0.42, roofD / 2);
  const rMinX = round3(minX + inset);
  const rMaxX = round3(maxX - inset);

  planes.push({
    id: 'roof-hip-south',
    vertices: [
      [minX, eaveY, maxZ],
      [maxX, eaveY, maxZ],
      [rMaxX, ridgeY, 0],
      [rMinX, ridgeY, 0],
    ],
  });
  planes.push({
    id: 'roof-hip-north',
    vertices: [
      [maxX, eaveY, minZ],
      [minX, eaveY, minZ],
      [rMinX, ridgeY, 0],
      [rMaxX, ridgeY, 0],
    ],
  });
  planes.push({
    id: 'roof-hip-west',
    vertices: [
      [minX, eaveY, minZ],
      [minX, eaveY, maxZ],
      [rMinX, ridgeY, 0],
    ],
  });
  planes.push({
    id: 'roof-hip-east',
    vertices: [
      [maxX, eaveY, maxZ],
      [maxX, eaveY, minZ],
      [rMaxX, ridgeY, 0],
    ],
  });

  return {
    style: spec.roofStyle,
    eaveY: round3(eaveY),
    ridgeY,
    pitchDeg: effectivePitch,
    overhangM: oh,
    planes,
    minX: round3(minX),
    maxX: round3(maxX),
    minZ: round3(minZ),
    maxZ: round3(maxZ),
    parapetHeightM: 0,
  };
}

export function generateBuilding(spec: BuildingSpec): GeneratedBuilding {
  const halfW = spec.widthM / 2;
  const halfD = spec.depthM / 2;
  const tExt = spec.exteriorWallThicknessM;
  const tInt = spec.interiorWallThicknessM;
  const innerW = spec.widthM - tExt * 2;
  const innerD = spec.depthM - tExt * 2;

  const slabs: SlabSpec[] = [];
  const stories: StoryData[] = [];
  const stairs: StairSpec[] = [];
  const porchColumns: ColumnSpec[] = [];

  // Foundation slab & footing plinth (bottom at y = -0.35 buried into ground, top at foundationHeightM)
  const foundTopY = spec.foundationHeightM;
  slabs.push({
    id: 'slab-foundation',
    story: -1,
    kind: 'foundation',
    x: -halfW - 0.15,
    z: -halfD - 0.15,
    width: round3(spec.widthM + 0.3),
    depth: round3(spec.depthM + 0.3),
    baseY: -0.3,
    thicknessM: round3(foundTopY + 0.3),
  });

  // Structural grid axes (consistent across stories)
  const westColX = round3(-innerW / 2 + innerW * 0.36);
  const eastColX = round3(-innerW / 2 + innerW * 0.6);
  const splitZ0 = round3(-innerD / 2 + innerD * 0.46);

  const gridAxesX = [
    { label: 'A', coord: round3(-halfW) },
    { label: 'B', coord: westColX },
    { label: 'C', coord: eastColX },
    { label: 'D', coord: round3(halfW) },
  ];
  const gridAxesZ = [
    { label: '1', coord: round3(-halfD) },
    { label: '2', coord: splitZ0 },
    { label: '3', coord: round3(halfD) },
  ];

  // Window sizing scaled by target windowRatio
  const targetGlazingScale = Math.max(0.55, Math.min(1.45, spec.windowRatio / 0.2));
  const winWidthBase = round3(1.55 * targetGlazingScale);
  const winHeightBase = round3(Math.min(spec.ceilingHeightM - 1.1, 1.4 * Math.sqrt(targetGlazingScale)));
  const winSillBase = round3(Math.max(0.75, 0.9 - (winHeightBase - 1.4) * 0.25));

  let exteriorWallAreaM2 = 0;
  let totalWindowAreaM2 = 0;
  let totalFloorAreaM2 = 0;

  for (let s = 0; s < spec.stories; s++) {
    const floorY = round3(foundTopY + s * (spec.ceilingHeightM + spec.slabThicknessM));
    const rooms = buildStoryRooms(spec, s);

    // Floor slab for upper levels
    if (s > 0) {
      slabs.push({
        id: `slab-story-${s}`,
        story: s,
        kind: 'floor',
        x: round3(-halfW),
        z: round3(-halfD),
        width: round3(spec.widthM),
        depth: round3(spec.depthM),
        baseY: round3(floorY - spec.slabThicknessM),
        thicknessM: spec.slabThicknessM,
      });
    }

    // 4 Exterior perimeter walls (centerline along perimeter inset by tExt/2)
    const wallInset = tExt / 2;
    const southZ = round3(halfD - wallInset);
    const northZ = round3(-halfD + wallInset);
    const westX = round3(-halfW + wallInset);
    const eastX = round3(halfW - wallInset);

    const extWalls: WallSegment[] = [
      {
        id: `w-s${s}-south`,
        story: s,
        kind: 'exterior',
        x1: -halfW,
        z1: southZ,
        x2: halfW,
        z2: southZ,
        baseY: floorY,
        heightM: spec.ceilingHeightM,
        thicknessM: tExt,
        lengthM: spec.widthM,
        side: 'south',
        openings: [],
      },
      {
        id: `w-s${s}-north`,
        story: s,
        kind: 'exterior',
        x1: halfW,
        z1: northZ,
        x2: -halfW,
        z2: northZ,
        baseY: floorY,
        heightM: spec.ceilingHeightM,
        thicknessM: tExt,
        lengthM: spec.widthM,
        side: 'north',
        openings: [],
      },
      {
        id: `w-s${s}-west`,
        story: s,
        kind: 'exterior',
        x1: westX,
        z1: northZ,
        x2: westX,
        z2: southZ,
        baseY: floorY,
        heightM: spec.ceilingHeightM,
        thicknessM: tExt,
        lengthM: round3(spec.depthM - tExt),
        side: 'west',
        openings: [],
      },
      {
        id: `w-s${s}-east`,
        story: s,
        kind: 'exterior',
        x1: eastX,
        z1: southZ,
        x2: eastX,
        z2: northZ,
        baseY: floorY,
        heightM: spec.ceilingHeightM,
        thicknessM: tExt,
        lengthM: round3(spec.depthM - tExt),
        side: 'east',
        openings: [],
      },
    ];

    // Add main entry door on ground floor south wall
    const southWall = extWalls[0];
    const entryCenterX = round3(halfW + (westColX + eastColX) / 2); // distance from wall start (-halfW)
    let entryExclusion: { start: number; end: number } | undefined;
    if (s === 0) {
      const doorW = spec.entryDoorWidthM;
      const doorH = Math.min(2.15, spec.ceilingHeightM - 0.3);
      southWall.openings.push({
        id: 'door-main-entry',
        kind: 'door',
        story: 0,
        wallId: southWall.id,
        offsetM: entryCenterX,
        widthM: doorW,
        heightM: round3(doorH),
        sillHeightM: 0,
        swingDir: 'in-right',
        layer: 'A-DOOR',
      });
      entryExclusion = { start: entryCenterX - doorW / 2 - 0.2, end: entryCenterX + doorW / 2 + 0.2 };
    }

    // Populate exterior windows with safe corner piers
    const longWallWinCount = spec.widthM >= 13.5 ? 4 : spec.widthM >= 10 ? 3 : 2;
    const shortWallWinCount = spec.depthM >= 9.5 ? 2 : 1;

    const southWins = createWindowOpeningsForWall(
      southWall,
      spec,
      longWallWinCount,
      winWidthBase,
      winHeightBase,
      winSillBase,
      entryExclusion
    );
    southWall.openings.push(...southWins);

    const northWins = createWindowOpeningsForWall(
      extWalls[1],
      spec,
      longWallWinCount,
      winWidthBase,
      winHeightBase,
      winSillBase
    );
    extWalls[1].openings.push(...northWins);

    const westWins = createWindowOpeningsForWall(
      extWalls[2],
      spec,
      shortWallWinCount,
      winWidthBase * 0.9,
      winHeightBase,
      winSillBase
    );
    // Avoid blocking interior garage access on ground floor west wall if garage attached
    if (s === 0 && spec.hasGarage) {
      extWalls[2].openings.push({
        id: 'door-garage-access',
        kind: 'door',
        story: 0,
        wallId: extWalls[2].id,
        offsetM: round3(extWalls[2].lengthM * 0.55),
        widthM: 0.9,
        heightM: 2.08,
        sillHeightM: 0,
        swingDir: 'in-left',
        layer: 'A-DOOR',
      });
      extWalls[2].openings.push(
        ...westWins.filter((w) => Math.abs(w.offsetM - extWalls[2].lengthM * 0.55) > 1.3)
      );
    } else {
      extWalls[2].openings.push(...westWins);
    }

    const eastWins = createWindowOpeningsForWall(
      extWalls[3],
      spec,
      shortWallWinCount,
      winWidthBase * 0.9,
      winHeightBase,
      winSillBase
    );
    extWalls[3].openings.push(...eastWins);

    // Interior partition walls derived directly from room boundaries
    const splitZ = rooms[0].z + rooms[0].depth;
    const westPartX = rooms[0].x + rooms[0].width;
    const eastPartX = rooms[3].x;

    const intWalls: WallSegment[] = [
      // West-to-center longitudinal partition (with wide cased opening to hallway)
      {
        id: `w-s${s}-int-west`,
        story: s,
        kind: 'interior',
        x1: westPartX,
        z1: -innerD / 2,
        x2: westPartX,
        z2: innerD / 2,
        baseY: floorY,
        heightM: spec.ceilingHeightM,
        thicknessM: tInt,
        lengthM: innerD,
        openings: [
          {
            id: `door-s${s}-int-w1`,
            kind: 'door',
            story: s,
            wallId: `w-s${s}-int-west`,
            offsetM: round3(innerD * 0.28),
            widthM: 0.86,
            heightM: 2.08,
            sillHeightM: 0,
            swingDir: 'in-right',
            layer: 'A-DOOR',
          },
          {
            id: `door-s${s}-int-w2`,
            kind: 'door',
            story: s,
            wallId: `w-s${s}-int-west`,
            offsetM: round3(innerD * 0.72),
            widthM: 0.92,
            heightM: 2.08,
            sillHeightM: 0,
            swingDir: 'in-left',
            layer: 'A-DOOR',
          },
        ],
      },
      // East-to-center longitudinal partition
      {
        id: `w-s${s}-int-east`,
        story: s,
        kind: 'interior',
        x1: eastPartX,
        z1: -innerD / 2,
        x2: eastPartX,
        z2: innerD / 2,
        baseY: floorY,
        heightM: spec.ceilingHeightM,
        thicknessM: tInt,
        lengthM: innerD,
        openings: [
          {
            id: `door-s${s}-int-e1`,
            kind: 'door',
            story: s,
            wallId: `w-s${s}-int-east`,
            offsetM: round3(innerD * 0.26),
            widthM: 0.86,
            heightM: 2.08,
            sillHeightM: 0,
            swingDir: 'in-left',
            layer: 'A-DOOR',
          },
          {
            id: `door-s${s}-int-e2`,
            kind: 'door',
            story: s,
            wallId: `w-s${s}-int-east`,
            offsetM: round3(innerD * 0.72),
            widthM: 0.92,
            heightM: 2.08,
            sillHeightM: 0,
            swingDir: 'in-right',
            layer: 'A-DOOR',
          },
        ],
      },
      // Transverse partition dividing north/south zones
      {
        id: `w-s${s}-int-cross`,
        story: s,
        kind: 'interior',
        x1: -innerW / 2,
        z1: splitZ,
        x2: innerW / 2,
        z2: splitZ,
        baseY: floorY,
        heightM: spec.ceilingHeightM,
        thicknessM: tInt,
        lengthM: innerW,
        openings: [
          {
            id: `door-s${s}-int-mid`,
            kind: 'door',
            story: s,
            wallId: `w-s${s}-int-cross`,
            offsetM: round3(innerW * 0.48),
            widthM: 0.96,
            heightM: 2.1,
            sillHeightM: 0,
            swingDir: 'in-right',
            layer: 'A-DOOR',
          },
        ],
      },
    ];

    // Structural aligned columns at grid intersections
    const columns: ColumnSpec[] = [];
    for (const gx of [westColX, eastColX]) {
      for (const gz of [splitZ0]) {
        columns.push({
          id: `col-s${s}-${gx}-${gz}`,
          x: gx,
          z: gz,
          baseY: floorY,
          heightM: spec.ceilingHeightM,
          widthM: 0.24,
          kind: 'structural',
        });
      }
    }

    // Sum wall/window areas & distribute glazing to habitable rooms
    let storyWinArea = 0;
    for (const w of extWalls) {
      exteriorWallAreaM2 += w.lengthM * w.heightM;
      for (const op of w.openings) {
        if (op.kind === 'window' || op.kind === 'sliding_door') {
          storyWinArea += op.widthM * op.heightM;
        }
      }
    }
    totalWindowAreaM2 += storyWinArea;

    const habitableRooms = rooms.filter((r) => r.habitable);
    const totalHabArea = habitableRooms.reduce((acc, r) => acc + r.areaM2, 0);
    for (const room of habitableRooms) {
      room.windowAreaM2 = round3(storyWinArea * (room.areaM2 / Math.max(1, totalHabArea)));
    }

    const grossAreaM2 = round3(spec.widthM * spec.depthM);
    totalFloorAreaM2 += grossAreaM2;

    stories.push({
      index: s,
      label: s === 0 ? 'Level 1 · Ground Floor' : `Level ${s + 1} · Upper Floor`,
      floorElevationY: floorY,
      rooms,
      walls: [...extWalls, ...intWalls],
      columns,
      grossAreaM2,
    });

    // Inter-story staircase
    if (s < spec.stories - 1) {
      const totalRise = spec.ceilingHeightM + spec.slabThicknessM;
      // Default to IRC-compliant riser <= 0.190 m unless override injected
      const targetRiserM =
        spec.stairRiserOverrideMm > 0 ? spec.stairRiserOverrideMm / 1000 : 0.185;
      const riserCount = Math.max(10, Math.ceil(totalRise / targetRiserM));
      const riserHeightM = round3(totalRise / riserCount);
      const treadDepthM = spec.stairRiserOverrideMm > 205 ? 0.22 : 0.27;
      const runLengthM = round3((riserCount - 1) * treadDepthM);
      stairs.push({
        id: `stair-${s}-to-${s + 1}`,
        fromStory: s,
        x: round3(westColX + 0.18),
        z: round3(-innerD / 2 + 1.9),
        widthM: 1.05,
        runLengthM,
        totalRiseM: round3(totalRise),
        riserCount,
        riserHeightM,
        treadDepthM,
        headroomM: round3(Math.max(2.1, spec.ceilingHeightM - 0.55)),
      });
    }
  }

  // Attached front porch (+Z south side)
  if (spec.hasPorch) {
    const porchW = round3(Math.min(spec.widthM - 0.6, Math.max(4.6, spec.widthM * 0.62)));
    const porchD = spec.porchDepthM;
    const porchTopY = round3(foundTopY - 0.04);
    slabs.push({
      id: 'slab-porch',
      story: 0,
      kind: 'porch',
      x: round3(-porchW / 2),
      z: round3(halfD),
      width: porchW,
      depth: porchD,
      baseY: -0.18,
      thicknessM: round3(porchTopY + 0.18),
    });

    const colCount = porchW >= 8 ? 4 : 3;
    const colStartX = -porchW / 2 + 0.35;
    const colEndX = porchW / 2 - 0.35;
    for (let i = 0; i < colCount; i++) {
      const cx = colStartX + ((colEndX - colStartX) * i) / (colCount - 1);
      porchColumns.push({
        id: `porch-col-${i}`,
        x: round3(cx),
        z: round3(halfD + porchD - 0.25),
        baseY: porchTopY,
        heightM: round3(Math.min(2.75, spec.ceilingHeightM - 0.05)),
        widthM: 0.2,
        kind: 'porch',
      });
    }
  }

  // Attached garage wing on west (-X) side
  let boundsMinX = -halfW - spec.roofOverhangM;
  if (spec.hasGarage) {
    const gW = spec.garageWidthM;
    const gD = Math.min(spec.depthM - 0.4, spec.garageDepthM);
    const gX = round3(-halfW - gW);
    const gZ = round3(halfD - gD);
    boundsMinX = Math.min(boundsMinX, gX - 0.4);

    slabs.push({
      id: 'slab-garage',
      story: 0,
      kind: 'garage',
      x: round3(gX - 0.1),
      z: round3(gZ - 0.1),
      width: round3(gW + 0.2),
      depth: round3(gD + 0.2),
      baseY: -0.25,
      thicknessM: round3(0.18 + 0.25),
    });

    // Paved driveway extending south from garage
    slabs.push({
      id: 'slab-driveway',
      story: -1,
      kind: 'driveway',
      x: round3(gX + 0.2),
      z: round3(halfD + 0.05),
      width: round3(gW - 0.4),
      depth: 5.8,
      baseY: -0.04,
      thicknessM: 0.07,
    });

    const gHeight = Math.min(2.9, spec.ceilingHeightM);
    const gWallT = 0.2;
    const gWalls: WallSegment[] = [
      {
        id: 'w-garage-south',
        story: 0,
        kind: 'garage',
        x1: gX,
        z1: halfD - gWallT / 2,
        x2: -halfW,
        z2: halfD - gWallT / 2,
        baseY: 0.18,
        heightM: gHeight,
        thicknessM: gWallT,
        lengthM: gW,
        side: 'south',
        openings: [
          {
            id: 'garage-door-main',
            kind: 'garage_door',
            story: 0,
            wallId: 'w-garage-south',
            offsetM: round3(gW / 2),
            widthM: round3(Math.min(4.8, Math.max(2.6, gW - 1.0))),
            heightM: 2.25,
            sillHeightM: 0,
            layer: 'A-DOOR',
          },
        ],
      },
      {
        id: 'w-garage-west',
        story: 0,
        kind: 'garage',
        x1: gX + gWallT / 2,
        z1: gZ,
        x2: gX + gWallT / 2,
        z2: halfD,
        baseY: 0.18,
        heightM: gHeight,
        thicknessM: gWallT,
        lengthM: gD,
        side: 'west',
        openings: [],
      },
      {
        id: 'w-garage-north',
        story: 0,
        kind: 'garage',
        x1: -halfW,
        z1: gZ + gWallT / 2,
        x2: gX,
        z2: gZ + gWallT / 2,
        baseY: 0.18,
        heightM: gHeight,
        thicknessM: gWallT,
        lengthM: gW,
        side: 'north',
        openings: [],
      },
    ];
    stories[0].walls.push(...gWalls);
    stories[0].rooms.push(
      makeRoom('s0-garage', 'Garage', 'garage', 0, gX + gWallT, gZ + gWallT, gW - gWallT, gD - gWallT * 2, false, true)
    );
    totalFloorAreaM2 += round3(gW * gD);
  }

  // Main roof eave elevation sits flush atop top story walls + top ceiling slab
  const topStory = stories[stories.length - 1];
  const eaveY = round3(topStory.floorElevationY + spec.ceilingHeightM + 0.18);
  const roof = buildRoofGeometry(spec, eaveY);

  const boundsMaxX = halfW + spec.roofOverhangM;
  const boundsMinZ = -halfD - spec.roofOverhangM;
  const boundsMaxZ = halfD + Math.max(spec.roofOverhangM, spec.hasPorch ? spec.porchDepthM + 0.4 : 0, spec.hasGarage ? 5.85 : 0);

  return {
    spec,
    stories,
    slabs,
    stairs,
    porchColumns,
    roof,
    totalFloorAreaM2: round3(totalFloorAreaM2),
    totalRoofHeightM: round3(roof.ridgeY),
    footprintAreaM2: round3(spec.widthM * spec.depthM),
    exteriorWallAreaM2: round3(exteriorWallAreaM2),
    totalWindowAreaM2: round3(totalWindowAreaM2),
    glazingRatioActual: round3(totalWindowAreaM2 / Math.max(1, exteriorWallAreaM2)),
    bounds: {
      minX: round3(boundsMinX),
      maxX: round3(boundsMaxX),
      minZ: round3(boundsMinZ),
      maxZ: round3(boundsMaxZ),
      maxY: round3(roof.ridgeY),
    },
    gridAxesX,
    gridAxesZ,
  };
}
