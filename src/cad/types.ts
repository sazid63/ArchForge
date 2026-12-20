export type UnitSystem = 'metric' | 'imperial';

export type RoofStyle = 'gable' | 'hip' | 'flat' | 'shed';

export type FoundationType = 'slab' | 'crawlspace' | 'basement';

export type FinishPaletteId = 'limestone' | 'cedar' | 'slate' | 'terracotta';

export type RoomType =
  | 'living'
  | 'kitchen'
  | 'dining'
  | 'entry'
  | 'bedroom'
  | 'primary_suite'
  | 'bathroom'
  | 'hallway'
  | 'study'
  | 'utility'
  | 'garage';

export type WallSide = 'north' | 'south' | 'east' | 'west';

export type ViewMode = 'studio' | 'floorplan' | 'model' | 'dxf';

export type CameraPreset = 'iso' | 'front' | 'rear' | 'east' | 'west' | 'top';

export type LightingPreset = 'daylight' | 'golden' | 'overcast';

export interface BuildingSpec {
  id: string;
  name: string;
  /** Overall exterior footprint width along X axis (meters). */
  widthM: number;
  /** Overall exterior footprint depth along Z axis (meters). */
  depthM: number;
  /** Number of habitable stories (1 to 3). */
  stories: 1 | 2 | 3;
  /** Floor-to-ceiling clear height per story (meters). */
  ceilingHeightM: number;
  /** Structural slab thickness between stories (meters). */
  slabThicknessM: number;
  /** Exterior wall thickness (meters). */
  exteriorWallThicknessM: number;
  /** Interior partition wall thickness (meters). */
  interiorWallThicknessM: number;
  /** Roof architectural form. */
  roofStyle: RoofStyle;
  /** Roof pitch in degrees (ignored visually for flat, used for drainage min slope check). */
  roofPitchDeg: number;
  /** Eave overhang past exterior face (meters). */
  roofOverhangM: number;
  /** Foundation structural system. */
  foundationType: FoundationType;
  /** Visible plinth height above grade (meters). */
  foundationHeightM: number;
  /** Include attached front porch deck + canopy + columns. */
  hasPorch: boolean;
  /** Porch depth projecting south (+Z) from main footprint (meters). */
  porchDepthM: number;
  /** Include attached single/double garage wing on west (-X) side. */
  hasGarage: boolean;
  /** Garage width along X (meters). */
  garageWidthM: number;
  /** Garage depth along Z (meters). */
  garageDepthM: number;
  /** Target window glazing ratio relative to exterior habitable wall area (0.06 to 0.42). */
  windowRatio: number;
  /** Minimum door width for egress compliance (meters). */
  entryDoorWidthM: number;
  /** Stair riser height override for testing verification (0 = auto IRC compliant). */
  stairRiserOverrideMm: number;
  /** Material palette ID. */
  finishId: FinishPaletteId;
  /** Display unit system (internal geometry is always strict SI meters). */
  units: UnitSystem;
}

export interface RoomRect {
  id: string;
  name: string;
  type: RoomType;
  story: number; // 0-indexed (0 = Ground)
  /** Interior bounds in meters, relative to footprint center (0,0). */
  x: number;
  z: number;
  width: number;
  depth: number;
  areaM2: number;
  habitable: boolean;
  windowAreaM2: number;
  hasExteriorWall: boolean;
}

export interface OpeningSpec {
  id: string;
  kind: 'door' | 'window' | 'garage_door' | 'sliding_door';
  story: number;
  wallId: string;
  /** Distance from wall start point to opening center (meters). */
  offsetM: number;
  widthM: number;
  heightM: number;
  sillHeightM: number;
  /** Swing side relative to wall normal for doors in 2D drafting. */
  swingDir?: 'in-left' | 'in-right' | 'out-left' | 'out-right';
  /** AutoCAD layer override. */
  layer: string;
}

export interface WallSegment {
  id: string;
  story: number;
  kind: 'exterior' | 'interior' | 'garage';
  /** Start and end coordinates in meters (footprint center = 0,0). */
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  /** Base Y elevation (bottom of wall) in meters. */
  baseY: number;
  heightM: number;
  thicknessM: number;
  lengthM: number;
  side?: WallSide;
  openings: OpeningSpec[];
}

export interface StairSpec {
  id: string;
  fromStory: number;
  x: number;
  z: number;
  widthM: number;
  runLengthM: number;
  totalRiseM: number;
  riserCount: number;
  riserHeightM: number;
  treadDepthM: number;
  /** Headroom clearance above flight (meters). */
  headroomM: number;
}

export interface ColumnSpec {
  id: string;
  x: number;
  z: number;
  baseY: number;
  heightM: number;
  widthM: number;
  kind: 'structural' | 'porch';
}

export interface SlabSpec {
  id: string;
  story: number;
  kind: 'foundation' | 'floor' | 'porch' | 'garage' | 'driveway';
  x: number;
  z: number;
  width: number;
  depth: number;
  baseY: number;
  thicknessM: number;
}

export interface RoofPlane {
  id: string;
  /** 3D quad or triangle vertices in world meters. */
  vertices: ReadonlyArray<readonly [number, number, number]>;
}

export interface RoofSpec {
  style: RoofStyle;
  eaveY: number;
  ridgeY: number;
  pitchDeg: number;
  overhangM: number;
  planes: RoofPlane[];
  /** Bounding footprint of roof eaves. */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  parapetHeightM: number;
}

export interface StoryData {
  index: number;
  label: string;
  floorElevationY: number;
  rooms: RoomRect[];
  walls: WallSegment[];
  columns: ColumnSpec[];
  grossAreaM2: number;
}

export interface GeneratedBuilding {
  spec: BuildingSpec;
  stories: StoryData[];
  slabs: SlabSpec[];
  stairs: StairSpec[];
  porchColumns: ColumnSpec[];
  roof: RoofSpec;
  totalFloorAreaM2: number;
  totalRoofHeightM: number;
  footprintAreaM2: number;
  exteriorWallAreaM2: number;
  totalWindowAreaM2: number;
  glazingRatioActual: number;
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    maxY: number;
  };
  gridAxesX: { label: string; coord: number }[];
  gridAxesZ: { label: string; coord: number }[];
}

export type CheckSeverity = 'pass' | 'warning' | 'error';

export interface VerificationCheck {
  id: string;
  code: string;
  title: string;
  standardRef: string;
  severity: CheckSeverity;
  measured: string;
  requirement: string;
  message: string;
  fixable: boolean;
}

export interface VerificationReport {
  checks: VerificationCheck[];
  passCount: number;
  warningCount: number;
  errorCount: number;
  isValidForExport: boolean;
}

export interface FinishPalette {
  id: FinishPaletteId;
  name: string;
  description: string;
  exteriorWall: string;
  exteriorAccent: string;
  interiorWall: string;
  roofColor: string;
  trimColor: string;
  foundationColor: string;
  woodColor: string;
  doorColor: string;
  windowFrameColor: string;
  swatchHex: string;
}

export interface DxfExportStats {
  totalLines: number;
  byteSize: number;
  layerCounts: Record<string, number>;
  entityCounts: Record<string, number>;
}
