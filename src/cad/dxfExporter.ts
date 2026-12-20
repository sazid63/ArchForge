import { DxfExportStats, GeneratedBuilding, OpeningSpec, WallSegment } from './types';

function f(n: number): string {
  return n.toFixed(4);
}

interface DxfLayerDef {
  name: string;
  color: number; // AutoCAD ACI color index (1-255)
  lineType: string;
}

const DXF_LAYERS: DxfLayerDef[] = [
  { name: 'A-FOUND', color: 8, lineType: 'CONTINUOUS' },
  { name: 'A-SLAB', color: 9, lineType: 'CONTINUOUS' },
  { name: 'A-WALL-EXTR', color: 7, lineType: 'CONTINUOUS' },
  { name: 'A-WALL-INTR', color: 251, lineType: 'CONTINUOUS' },
  { name: 'A-DOOR', color: 32, lineType: 'CONTINUOUS' },
  { name: 'A-GLAZ', color: 140, lineType: 'CONTINUOUS' },
  { name: 'A-ROOF', color: 24, lineType: 'CONTINUOUS' },
  { name: 'A-STAIR', color: 44, lineType: 'CONTINUOUS' },
  { name: 'A-COLS', color: 1, lineType: 'CONTINUOUS' },
  { name: 'A-GRID', color: 253, lineType: 'DASHED' },
  { name: 'A-ANNO', color: 5, lineType: 'CONTINUOUS' },
  { name: 'A-SITE', color: 84, lineType: 'CONTINUOUS' },
];

class DxfWriter {
  private lines: string[] = [];
  public layerCounts: Record<string, number> = {};
  public entityCounts: Record<string, number> = {};

  private push(code: number, value: string | number): void {
    this.lines.push(String(code), String(value));
  }

  private bump(entity: string, layer: string): void {
    this.layerCounts[layer] = (this.layerCounts[layer] ?? 0) + 1;
    this.entityCounts[entity] = (this.entityCounts[entity] ?? 0) + 1;
  }

  public addHeader(units: 'metric' | 'imperial'): void {
    this.push(0, 'SECTION');
    this.push(2, 'HEADER');
    this.push(9, '$ACADVER');
    this.push(1, 'AC1024'); // AutoCAD 2010+
    this.push(9, '$INSUNITS');
    this.push(70, units === 'imperial' ? 2 : 6); // 6 = meters, 2 = feet (geometry exported in meters)
    this.push(9, '$MEASUREMENT');
    this.push(70, 1); // Metric coordinate base
    this.push(0, 'ENDSEC');
  }

  public addTables(): void {
    this.push(0, 'SECTION');
    this.push(2, 'TABLES');

    // LineTypes
    this.push(0, 'TABLE');
    this.push(2, 'LTYPE');
    this.push(70, 2);

    this.push(0, 'LTYPE');
    this.push(2, 'CONTINUOUS');
    this.push(70, 0);
    this.push(3, 'Solid line');
    this.push(72, 65);
    this.push(73, 0);
    this.push(40, 0.0);

    this.push(0, 'LTYPE');
    this.push(2, 'DASHED');
    this.push(70, 0);
    this.push(3, 'Dashed __ __ __');
    this.push(72, 65);
    this.push(73, 2);
    this.push(40, 0.75);
    this.push(49, 0.5);
    this.push(49, -0.25);
    this.push(0, 'ENDTAB');

    // Layers
    this.push(0, 'TABLE');
    this.push(2, 'LAYER');
    this.push(70, DXF_LAYERS.length);
    for (const layer of DXF_LAYERS) {
      this.push(0, 'LAYER');
      this.push(2, layer.name);
      this.push(70, 0);
      this.push(62, layer.color);
      this.push(6, layer.lineType);
    }
    this.push(0, 'ENDTAB');

    this.push(0, 'ENDSEC');
  }

  public startEntities(): void {
    this.push(0, 'SECTION');
    this.push(2, 'ENTITIES');
  }

  public endFile(): void {
    this.push(0, 'ENDSEC');
    this.push(0, 'EOF');
  }

  /** Note: AutoCAD uses Z-up; Three.js uses Y-up. We convert (x, y, z) -> (x, -z, y) for true CAD orientation! */
  private cadPoint(x: number, y: number, z: number): readonly [number, number, number] {
    return [x, -z, y];
  }

  public addLine3D(
    layer: string,
    p1: readonly [number, number, number],
    p2: readonly [number, number, number]
  ): void {
    const a = this.cadPoint(p1[0], p1[1], p1[2]);
    const b = this.cadPoint(p2[0], p2[1], p2[2]);
    this.push(0, 'LINE');
    this.push(8, layer);
    this.push(10, f(a[0]));
    this.push(20, f(a[1]));
    this.push(30, f(a[2]));
    this.push(11, f(b[0]));
    this.push(21, f(b[1]));
    this.push(31, f(b[2]));
    this.bump('LINE', layer);
  }

  public addFace3D(
    layer: string,
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
    p4?: readonly [number, number, number]
  ): void {
    const a = this.cadPoint(p1[0], p1[1], p1[2]);
    const b = this.cadPoint(p2[0], p2[1], p2[2]);
    const c = this.cadPoint(p3[0], p3[1], p3[2]);
    const d = p4 ? this.cadPoint(p4[0], p4[1], p4[2]) : c;
    this.push(0, '3DFACE');
    this.push(8, layer);
    this.push(10, f(a[0]));
    this.push(20, f(a[1]));
    this.push(30, f(a[2]));
    this.push(11, f(b[0]));
    this.push(21, f(b[1]));
    this.push(31, f(b[2]));
    this.push(12, f(c[0]));
    this.push(22, f(c[1]));
    this.push(32, f(c[2]));
    this.push(13, f(d[0]));
    this.push(23, f(d[1]));
    this.push(33, f(d[2]));
    this.bump('3DFACE', layer);
  }

  public addBox3D(
    layer: string,
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number
  ): void {
    const p000 = [minX, minY, minZ] as const;
    const p100 = [maxX, minY, minZ] as const;
    const p101 = [maxX, minY, maxZ] as const;
    const p001 = [minX, minY, maxZ] as const;
    const p010 = [minX, maxY, minZ] as const;
    const p110 = [maxX, maxY, minZ] as const;
    const p111 = [maxX, maxY, maxZ] as const;
    const p011 = [minX, maxY, maxZ] as const;

    // 6 watertight oriented faces
    this.addFace3D(layer, p000, p001, p101, p100); // bottom
    this.addFace3D(layer, p010, p110, p111, p011); // top
    this.addFace3D(layer, p001, p011, p111, p101); // south (+Z)
    this.addFace3D(layer, p100, p110, p010, p000); // north (-Z)
    this.addFace3D(layer, p000, p010, p011, p001); // west (-X)
    this.addFace3D(layer, p101, p111, p110, p100); // east (+X)
  }

  public addArc(
    layer: string,
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    startAngleDeg: number,
    endAngleDeg: number
  ): void {
    const center = this.cadPoint(cx, cy, cz);
    this.push(0, 'ARC');
    this.push(8, layer);
    this.push(10, f(center[0]));
    this.push(20, f(center[1]));
    this.push(30, f(center[2]));
    this.push(40, f(radius));
    this.push(50, f(startAngleDeg));
    this.push(51, f(endAngleDeg));
    this.bump('ARC', layer);
  }

  public addText(layer: string, x: number, y: number, z: number, height: number, text: string): void {
    const pos = this.cadPoint(x, y, z);
    const safe = text.replace(/[\r\n]/g, ' ').slice(0, 64);
    this.push(0, 'TEXT');
    this.push(8, layer);
    this.push(10, f(pos[0]));
    this.push(20, f(pos[1]));
    this.push(30, f(pos[2]));
    this.push(40, f(height));
    this.push(1, safe);
    this.bump('TEXT', layer);
  }

  public build(): { content: string; stats: DxfExportStats } {
    const content = this.lines.join('\r\n') + '\r\n';
    return {
      content,
      stats: {
        totalLines: this.lines.length,
        byteSize: new TextEncoder().encode(content).byteLength,
        layerCounts: { ...this.layerCounts },
        entityCounts: { ...this.entityCounts },
      },
    };
  }
}

function addWallBoxWithOpenings(writer: DxfWriter, wall: WallSegment): void {
  const layer = wall.kind === 'interior' ? 'A-WALL-INTR' : 'A-WALL-EXTR';
  const dx = wall.x2 - wall.x1;
  const dz = wall.z2 - wall.z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.01) return;

  const isHorizontal = Math.abs(dx) >= Math.abs(dz);
  const halfT = wall.thicknessM / 2;
  const dirSign = isHorizontal ? Math.sign(dx) || 1 : Math.sign(dz) || 1;

  const sortedOps: OpeningSpec[] = [...wall.openings].sort((a, b) => a.offsetM - b.offsetM);

  const emitSolidSegment = (s0: number, s1: number, y0: number, y1: number, targetLayer: string) => {
    if (s1 - s0 < 0.02 || y1 - y0 < 0.02) return;
    if (isHorizontal) {
      const xA = wall.x1 + dirSign * s0;
      const xB = wall.x1 + dirSign * s1;
      writer.addBox3D(
        targetLayer,
        Math.min(xA, xB),
        y0,
        wall.z1 - halfT,
        Math.max(xA, xB),
        y1,
        wall.z1 + halfT
      );
    } else {
      const zA = wall.z1 + dirSign * s0;
      const zB = wall.z1 + dirSign * s1;
      writer.addBox3D(
        targetLayer,
        wall.x1 - halfT,
        y0,
        Math.min(zA, zB),
        wall.x1 + halfT,
        y1,
        Math.max(zA, zB)
      );
    }
  };

  let cursor = 0;
  for (const op of sortedOps) {
    const start = Math.max(0, op.offsetM - op.widthM / 2);
    const end = Math.min(len, op.offsetM + op.widthM / 2);
    if (start < cursor) continue;

    // Pier before opening
    emitSolidSegment(cursor, start, wall.baseY, wall.baseY + wall.heightM, layer);

    // Sill below opening
    if (op.sillHeightM > 0.02) {
      emitSolidSegment(start, end, wall.baseY, wall.baseY + op.sillHeightM, layer);
    }

    // Header above opening
    const topY = wall.baseY + op.sillHeightM + op.heightM;
    if (wall.baseY + wall.heightM - topY > 0.02) {
      emitSolidSegment(start, end, topY, wall.baseY + wall.heightM, layer);
    }

    // Glazing or Door plane
    const opLayer = op.kind === 'window' || op.kind === 'sliding_door' ? 'A-GLAZ' : 'A-DOOR';
    if (isHorizontal) {
      const xA = wall.x1 + dirSign * start;
      const xB = wall.x1 + dirSign * end;
      writer.addFace3D(
        opLayer,
        [Math.min(xA, xB), wall.baseY + op.sillHeightM, wall.z1],
        [Math.max(xA, xB), wall.baseY + op.sillHeightM, wall.z1],
        [Math.max(xA, xB), topY, wall.z1],
        [Math.min(xA, xB), topY, wall.z1]
      );
      if (op.kind === 'door' && wall.story === 0) {
        writer.addArc('A-DOOR', Math.min(xA, xB), wall.baseY + 0.02, wall.z1, op.widthM, 0, 90);
      }
    } else {
      const zA = wall.z1 + dirSign * start;
      const zB = wall.z1 + dirSign * end;
      writer.addFace3D(
        opLayer,
        [wall.x1, wall.baseY + op.sillHeightM, Math.min(zA, zB)],
        [wall.x1, wall.baseY + op.sillHeightM, Math.max(zA, zB)],
        [wall.x1, topY, Math.max(zA, zB)],
        [wall.x1, topY, Math.min(zA, zB)]
      );
    }

    cursor = end;
  }

  emitSolidSegment(cursor, len, wall.baseY, wall.baseY + wall.heightM, layer);
}

/**
 * Generates a standards-compliant AutoCAD R2010 (AC1024) ASCII DXF file
 * directly from the verified parametric residential building geometry.
 */
export function exportBuildingToDxf(building: GeneratedBuilding): {
  content: string;
  stats: DxfExportStats;
} {
  const writer = new DxfWriter();
  writer.addHeader(building.spec.units);
  writer.addTables();
  writer.startEntities();

  // 1. Slabs & foundation
  for (const slab of building.slabs) {
    const layer =
      slab.kind === 'foundation'
        ? 'A-FOUND'
        : slab.kind === 'driveway'
          ? 'A-SITE'
          : 'A-SLAB';
    writer.addBox3D(
      layer,
      slab.x,
      slab.baseY,
      slab.z,
      slab.x + slab.width,
      slab.baseY + slab.thicknessM,
      slab.z + slab.depth
    );
  }

  // 2. Stories: Walls, Columns, Room Annotations
  for (const story of building.stories) {
    for (const wall of story.walls) {
      addWallBoxWithOpenings(writer, wall);
    }

    for (const col of story.columns) {
      const hw = col.widthM / 2;
      writer.addBox3D(
        'A-COLS',
        col.x - hw,
        col.baseY,
        col.z - hw,
        col.x + hw,
        col.baseY + col.heightM,
        col.z + hw
      );
    }

    for (const room of story.rooms) {
      writer.addText(
        'A-ANNO',
        room.x + room.width * 0.25,
        story.floorElevationY + 0.05,
        room.z + room.depth * 0.5,
        0.24,
        `${room.name} (${room.areaM2.toFixed(1)}m2)`
      );
    }
  }

  // 3. Porch Columns
  for (const col of building.porchColumns) {
    const hw = col.widthM / 2;
    writer.addBox3D(
      'A-COLS',
      col.x - hw,
      col.baseY,
      col.z - hw,
      col.x + hw,
      col.baseY + col.heightM,
      col.z + hw
    );
  }

  // 4. Staircases (individual treads)
  for (const stair of building.stairs) {
    const storyBase = building.stories[stair.fromStory].floorElevationY;
    for (let i = 0; i < stair.riserCount; i++) {
      const z0 = stair.z + i * stair.treadDepthM;
      const yTop = storyBase + (i + 1) * stair.riserHeightM;
      writer.addBox3D(
        'A-STAIR',
        stair.x,
        yTop - stair.riserHeightM,
        z0,
        stair.x + stair.widthM,
        yTop,
        z0 + stair.treadDepthM
      );
    }
  }

  // 5. Roof planes
  for (const plane of building.roof.planes) {
    const v = plane.vertices;
    if (v.length === 4) {
      writer.addFace3D('A-ROOF', v[0], v[1], v[2], v[3]);
    } else if (v.length === 3) {
      writer.addFace3D('A-ROOF', v[0], v[1], v[2]);
    }
  }

  // 6. Structural Grid Lines & Labels
  const gridPad = 2.0;
  for (const ax of building.gridAxesX) {
    writer.addLine3D(
      'A-GRID',
      [ax.coord, 0, building.bounds.minZ - gridPad],
      [ax.coord, 0, building.bounds.maxZ + gridPad]
    );
    writer.addText('A-ANNO', ax.coord - 0.12, 0.02, building.bounds.minZ - gridPad - 0.4, 0.32, ax.label);
  }
  for (const az of building.gridAxesZ) {
    writer.addLine3D(
      'A-GRID',
      [building.bounds.minX - gridPad, 0, az.coord],
      [building.bounds.maxX + gridPad, 0, az.coord]
    );
    writer.addText('A-ANNO', building.bounds.minX - gridPad - 0.6, 0.02, az.coord + 0.12, 0.32, az.label);
  }

  writer.endFile();
  return writer.build();
}
