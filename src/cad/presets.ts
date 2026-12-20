import { BuildingSpec, FinishPalette, FinishPaletteId } from './types';

export const FINISH_PALETTES: Record<FinishPaletteId, FinishPalette> = {
  limestone: {
    id: 'limestone',
    name: 'Limestone & Zinc',
    description: 'Smooth architectural plaster, standing-seam dark zinc roof, oak porch.',
    exteriorWall: '#ECEAE4',
    exteriorAccent: '#CFCBC2',
    interiorWall: '#F7F6F2',
    roofColor: '#363C42',
    trimColor: '#2B3036',
    foundationColor: '#8B8D8E',
    woodColor: '#9C734B',
    doorColor: '#2C3847',
    windowFrameColor: '#252B31',
    swatchHex: '#ECEAE4',
  },
  cedar: {
    id: 'cedar',
    name: 'Warm Cedar',
    description: 'Board-formed light concrete base, western red cedar siding, matte charcoal roof.',
    exteriorWall: '#B98D63',
    exteriorAccent: '#E3E0DA',
    interiorWall: '#F5F4F0',
    roofColor: '#2E3236',
    trimColor: '#3A322B',
    foundationColor: '#7E8285',
    woodColor: '#8C6239',
    doorColor: '#1F2933',
    windowFrameColor: '#22262A',
    swatchHex: '#B98D63',
  },
  slate: {
    id: 'slate',
    name: 'Nordic Slate',
    description: 'Crisp pale mineral stucco, cool slate roof, blackened steel frames.',
    exteriorWall: '#DCE1E6',
    exteriorAccent: '#4C5662',
    interiorWall: '#F4F6F8',
    roofColor: '#27303A',
    trimColor: '#1F252C',
    foundationColor: '#727A82',
    woodColor: '#8B7158',
    doorColor: '#1D4ED8',
    windowFrameColor: '#1E242B',
    swatchHex: '#4C5662',
  },
  terracotta: {
    id: 'terracotta',
    name: 'Clay & Stucco',
    description: 'Sun-washed mineral render, fired clay roof planes, walnut joinery.',
    exteriorWall: '#E6D8C8',
    exteriorAccent: '#B7684F',
    interiorWall: '#F8F4EF',
    roofColor: '#9A4F38',
    trimColor: '#4A3830',
    foundationColor: '#8F8980',
    woodColor: '#6F4E37',
    doorColor: '#3F2D24',
    windowFrameColor: '#3A2E28',
    swatchHex: '#9A4F38',
  },
};

export const BUILDING_PRESETS: BuildingSpec[] = [
  {
    id: 'modern-cantilever',
    name: 'Modern Cantilever Villa',
    widthM: 14,
    depthM: 10,
    stories: 2,
    ceilingHeightM: 2.9,
    slabThicknessM: 0.28,
    exteriorWallThicknessM: 0.24,
    interiorWallThicknessM: 0.14,
    roofStyle: 'flat',
    roofPitchDeg: 3,
    roofOverhangM: 0.6,
    foundationType: 'slab',
    foundationHeightM: 0.45,
    hasPorch: true,
    porchDepthM: 2.2,
    hasGarage: true,
    garageWidthM: 6.2,
    garageDepthM: 6.4,
    windowRatio: 0.24,
    entryDoorWidthM: 1.0,
    stairRiserOverrideMm: 0,
    finishId: 'limestone',
    units: 'metric',
  },
  {
    id: 'suburban-craftsman',
    name: 'Suburban Gable Craftsman',
    widthM: 12.6,
    depthM: 9.6,
    stories: 2,
    ceilingHeightM: 2.75,
    slabThicknessM: 0.25,
    exteriorWallThicknessM: 0.22,
    interiorWallThicknessM: 0.13,
    roofStyle: 'gable',
    roofPitchDeg: 28,
    roofOverhangM: 0.65,
    foundationType: 'crawlspace',
    foundationHeightM: 0.65,
    hasPorch: true,
    porchDepthM: 2.4,
    hasGarage: true,
    garageWidthM: 6.0,
    garageDepthM: 6.2,
    windowRatio: 0.18,
    entryDoorWidthM: 0.96,
    stairRiserOverrideMm: 0,
    finishId: 'slate',
    units: 'imperial',
  },
  {
    id: 'courtyard-bungalow',
    name: 'Timber Hip Residence',
    widthM: 15.2,
    depthM: 10.4,
    stories: 1,
    ceilingHeightM: 3.0,
    slabThicknessM: 0.25,
    exteriorWallThicknessM: 0.24,
    interiorWallThicknessM: 0.14,
    roofStyle: 'hip',
    roofPitchDeg: 22,
    roofOverhangM: 0.75,
    foundationType: 'slab',
    foundationHeightM: 0.4,
    hasPorch: true,
    porchDepthM: 2.2,
    hasGarage: false,
    garageWidthM: 6.0,
    garageDepthM: 6.0,
    windowRatio: 0.22,
    entryDoorWidthM: 1.0,
    stairRiserOverrideMm: 0,
    finishId: 'cedar',
    units: 'metric',
  },
  {
    id: 'hillside-shed',
    name: 'Clay Shed Townhouse',
    widthM: 10.8,
    depthM: 9.2,
    stories: 3,
    ceilingHeightM: 2.7,
    slabThicknessM: 0.26,
    exteriorWallThicknessM: 0.24,
    interiorWallThicknessM: 0.14,
    roofStyle: 'shed',
    roofPitchDeg: 14,
    roofOverhangM: 0.55,
    foundationType: 'basement',
    foundationHeightM: 0.75,
    hasPorch: true,
    porchDepthM: 1.9,
    hasGarage: false,
    garageWidthM: 5.8,
    garageDepthM: 6.0,
    windowRatio: 0.2,
    entryDoorWidthM: 0.95,
    stairRiserOverrideMm: 0,
    finishId: 'terracotta',
    units: 'metric',
  },
];

export interface PromptParseResult {
  spec: BuildingSpec;
  appliedNotes: string[];
}

/**
 * Deterministic architectural natural-language spec parser.
 * Converts structured phrases into exact parametric constraints without hallucination.
 */
export function parseSpecFromPrompt(prompt: string, base: BuildingSpec): PromptParseResult {
  const lower = prompt.toLowerCase();
  const next: BuildingSpec = { ...base, id: 'custom-dsl' };
  const notes: string[] = [];

  // Stories
  const storyMatch = lower.match(/\b([123])\s*(?:story|stories|storey|storeys|floor|floors|level|levels)\b/);
  if (storyMatch) {
    const s = Number(storyMatch[1]);
    if (s === 1 || s === 2 || s === 3) {
      next.stories = s;
      notes.push(`Stories set to ${s}`);
    }
  } else if (lower.includes('single story') || lower.includes('bungalow')) {
    next.stories = 1;
    notes.push('Stories set to 1 (bungalow)');
  } else if (lower.includes('two story') || lower.includes('duplex')) {
    next.stories = 2;
    notes.push('Stories set to 2');
  } else if (lower.includes('three story')) {
    next.stories = 3;
    notes.push('Stories set to 3');
  }

  // Footprint dimensions e.g. "14x10m", "16 by 11 m", "45x32 ft"
  const dimMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:x|by|×)\s*(\d+(?:\.\d+)?)\s*(m|meter|meters|ft|feet)?\b/);
  if (dimMatch) {
    const rawW = Number(dimMatch[1]);
    const rawD = Number(dimMatch[2]);
    const unit = dimMatch[3] ?? '';
    const isFeet = unit.startsWith('ft') || unit.startsWith('feet') || rawW > 26 || rawD > 26;
    const factor = isFeet ? 0.3048 : 1;
    next.widthM = Math.max(8, Math.min(22, Number((rawW * factor).toFixed(1))));
    next.depthM = Math.max(7, Math.min(16, Number((rawD * factor).toFixed(1))));
    if (isFeet) {
      next.units = 'imperial';
      notes.push(`Footprint parsed as ${rawW}×${rawD} ft (${next.widthM}×${next.depthM} m)`);
    } else {
      notes.push(`Footprint set to ${next.widthM}×${next.depthM} m`);
    }
  }

  // Roof style
  if (lower.includes('gable')) {
    next.roofStyle = 'gable';
    next.roofPitchDeg = Math.max(next.roofPitchDeg, 26);
    notes.push('Roof set to gable');
  } else if (lower.includes('hip')) {
    next.roofStyle = 'hip';
    next.roofPitchDeg = Math.max(next.roofPitchDeg, 20);
    notes.push('Roof set to hip');
  } else if (lower.includes('shed') || lower.includes('mono') || lower.includes('lean-to')) {
    next.roofStyle = 'shed';
    next.roofPitchDeg = Math.max(10, Math.min(22, next.roofPitchDeg));
    notes.push('Roof set to shed');
  } else if (lower.includes('flat') || lower.includes('modern') || lower.includes('parapet')) {
    next.roofStyle = 'flat';
    next.roofPitchDeg = 3;
    notes.push('Roof set to flat parapet');
  }

  // Garage
  if (lower.includes('no garage') || lower.includes('without garage')) {
    next.hasGarage = false;
    notes.push('Garage disabled');
  } else if (lower.includes('garage')) {
    next.hasGarage = true;
    notes.push('Attached garage enabled');
  }

  // Porch
  if (lower.includes('no porch') || lower.includes('without porch')) {
    next.hasPorch = false;
    notes.push('Porch disabled');
  } else if (lower.includes('porch') || lower.includes('deck') || lower.includes('veranda')) {
    next.hasPorch = true;
    notes.push('Front porch enabled');
  }

  // Glazing
  if (lower.includes('glass') || lower.includes('bright') || lower.includes('large window')) {
    next.windowRatio = 0.28;
    notes.push('Glazing ratio raised to 28%');
  } else if (lower.includes('small window') || lower.includes('minimal window')) {
    next.windowRatio = 0.12;
    notes.push('Glazing ratio set to 12%');
  }

  // Finishes
  if (lower.includes('cedar') || lower.includes('timber') || lower.includes('wood')) {
    next.finishId = 'cedar';
    notes.push('Finish set to Warm Cedar');
  } else if (lower.includes('slate') || lower.includes('nordic') || lower.includes('blue')) {
    next.finishId = 'slate';
    notes.push('Finish set to Nordic Slate');
  } else if (lower.includes('clay') || lower.includes('terracotta') || lower.includes('warm')) {
    next.finishId = 'terracotta';
    notes.push('Finish set to Clay & Stucco');
  } else if (lower.includes('limestone') || lower.includes('concrete') || lower.includes('white')) {
    next.finishId = 'limestone';
    notes.push('Finish set to Limestone & Zinc');
  }

  if (lower.includes('basement')) {
    next.foundationType = 'basement';
    next.foundationHeightM = 0.75;
    notes.push('Foundation set to basement plinth');
  } else if (lower.includes('crawlspace')) {
    next.foundationType = 'crawlspace';
    next.foundationHeightM = 0.65;
    notes.push('Foundation set to crawlspace');
  } else if (lower.includes('slab')) {
    next.foundationType = 'slab';
    next.foundationHeightM = 0.45;
    notes.push('Foundation set to slab-on-grade');
  }

  // Update friendly name
  const roofLabel = next.roofStyle.charAt(0).toUpperCase() + next.roofStyle.slice(1);
  next.name = `Custom ${next.stories}-Story ${roofLabel}`;

  return { spec: next, appliedNotes: notes };
}

export function formatLength(meters: number, units: BuildingSpec['units'], decimals = 2): string {
  if (units === 'imperial') {
    const totalInches = meters * 39.3700787;
    const feet = Math.floor(totalInches / 12);
    const inches = Math.round(totalInches - feet * 12);
    if (inches === 12) {
      return `${feet + 1}'-0"`;
    }
    return `${feet}'-${inches}"`;
  }
  return `${meters.toFixed(decimals)} m`;
}

export function formatArea(m2: number, units: BuildingSpec['units']): string {
  if (units === 'imperial') {
    return `${Math.round(m2 * 10.7639104).toLocaleString()} ft²`;
  }
  return `${Math.round(m2).toLocaleString()} m²`;
}
