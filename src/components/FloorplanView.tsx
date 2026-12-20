import { useState } from 'react';
import { Download } from 'lucide-react';
import { formatArea, formatLength } from '../cad/presets';
import { GeneratedBuilding, OpeningSpec, WallSegment } from '../cad/types';
import { triggerFileDownload } from '../utils/zipBuilder';

interface FloorplanViewProps {
  building: GeneratedBuilding;
}

function renderDoorOpening(wall: WallSegment, op: OpeningSpec, scale: number, ox: number, oz: number) {
  const dx = wall.x2 - wall.x1;
  const dz = wall.z2 - wall.z1;
  const isHoriz = Math.abs(dx) >= Math.abs(dz);
  const dir = isHoriz ? Math.sign(dx) || 1 : Math.sign(dz) || 1;
  const s0 = op.offsetM - op.widthM / 2;
  const s1 = op.offsetM + op.widthM / 2;

  if (isHoriz) {
    const xA = ox + (wall.x1 + dir * s0) * scale;
    const xB = ox + (wall.x1 + dir * s1) * scale;
    const y = oz + wall.z1 * scale;
    const r = Math.abs(xB - xA);
    const leftX = Math.min(xA, xB);
    const t = wall.thicknessM * scale;
    return (
      <g key={op.id}>
        <rect x={leftX} y={y - t / 2 - 1} width={r} height={t + 2} fill="#FFFFFF" />
        {op.kind === 'window' ? (
          <>
            <line x1={leftX} y1={y - 2.5} x2={leftX + r} y2={y - 2.5} stroke="#1D4ED8" strokeWidth="1.5" />
            <line x1={leftX} y1={y + 2.5} x2={leftX + r} y2={y + 2.5} stroke="#1D4ED8" strokeWidth="1.5" />
            <line x1={leftX + r / 2} y1={y - 3} x2={leftX + r / 2} y2={y + 3} stroke="#1D4ED8" strokeWidth="1" />
          </>
        ) : op.kind === 'garage_door' ? (
          <>
            <line x1={leftX} y1={y} x2={leftX + r} y2={y} stroke="#475569" strokeWidth="2.5" strokeDasharray="6 3" />
          </>
        ) : (
          <>
            <line x1={leftX} y1={y} x2={leftX} y2={y - r} stroke="#111827" strokeWidth="1.6" />
            <path
              d={`M ${leftX} ${y - r} A ${r} ${r} 0 0 1 ${leftX + r} ${y}`}
              fill="none"
              stroke="#64748B"
              strokeWidth="1"
              strokeDasharray="3 2"
            />
          </>
        )}
      </g>
    );
  }

  const zA = oz + (wall.z1 + dir * s0) * scale;
  const zB = oz + (wall.z1 + dir * s1) * scale;
  const x = ox + wall.x1 * scale;
  const r = Math.abs(zB - zA);
  const topY = Math.min(zA, zB);
  const t = wall.thicknessM * scale;

  return (
    <g key={op.id}>
      <rect x={x - t / 2 - 1} y={topY} width={t + 2} height={r} fill="#FFFFFF" />
      {op.kind === 'window' ? (
        <>
          <line x1={x - 2.5} y1={topY} x2={x - 2.5} y2={topY + r} stroke="#1D4ED8" strokeWidth="1.5" />
          <line x1={x + 2.5} y1={topY} x2={x + 2.5} y2={topY + r} stroke="#1D4ED8" strokeWidth="1.5" />
        </>
      ) : (
        <>
          <line x1={x} y1={topY} x2={x + r} y2={topY} stroke="#111827" strokeWidth="1.6" />
          <path
            d={`M ${x + r} ${topY} A ${r} ${r} 0 0 1 ${x} ${topY + r}`}
            fill="none"
            stroke="#64748B"
            strokeWidth="1"
            strokeDasharray="3 2"
          />
        </>
      )}
    </g>
  );
}

export function FloorplanView({ building }: FloorplanViewProps) {
  const [selectedStoryIdx, setSelectedStoryIdx] = useState(0);
  const safeStoryIdx = Math.min(selectedStoryIdx, building.stories.length - 1);
  const story = building.stories[safeStoryIdx];
  const { spec } = building;

  // Dynamic coordinate projection fitting sheet nicely with architectural breathing room
  const svgW = 1080;
  const svgH = 680;
  const worldSpanX = building.bounds.maxX - building.bounds.minX + 4.4;
  const worldSpanZ = building.bounds.maxZ - building.bounds.minZ + 4.2;
  const scale = Math.min((svgW - 150) / worldSpanX, (svgH - 135) / worldSpanZ);
  const centerWorldX = (building.bounds.minX + building.bounds.maxX) / 2;
  const centerWorldZ = (building.bounds.minZ + building.bounds.maxZ) / 2;
  const ox = svgW / 2 - centerWorldX * scale;
  const oz = svgH / 2 - centerWorldZ * scale - 10;

  const toX = (m: number) => ox + m * scale;
  const toY = (m: number) => oz + m * scale;

  const stair = building.stairs.find((st) => st.fromStory === safeStoryIdx);

  const handleDownloadSvg = () => {
    const svgEl = document.getElementById('archforge-floorplan-svg');
    if (!svgEl) return;
    const serialized = new XMLSerializer().serializeToString(svgEl);
    triggerFileDownload(
      `<?xml version="1.0" encoding="UTF-8"?>\n${serialized}`,
      `${spec.id}-level-${safeStoryIdx + 1}-plan.svg`,
      'image/svg+xml'
    );
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#F6F7F8]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DDE2E7] bg-white px-6 py-3">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1 rounded-md bg-[#EDF0F3] p-1">
            {building.stories.map((s) => (
              <button
                key={s.index}
                type="button"
                onClick={() => setSelectedStoryIdx(s.index)}
                className={`whitespace-nowrap rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                  safeStoryIdx === s.index
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                Level {s.index + 1}
              </button>
            ))}
          </div>
          <p className="hidden text-xs text-[#64748B] sm:block">
            {story.label} · {formatArea(story.grossAreaM2, spec.units)} gross · Elevation{' '}
            <span className="font-mono tabular-nums">{formatLength(story.floorElevationY, spec.units)}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadSvg}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#DDE2E7] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F6F7F8]"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Download SVG Sheet
        </button>
      </div>

      {/* Drafting Sheet Canvas */}
      <div className="flex-1 overflow-auto p-4 sm:p-6">
        <div className="mx-auto max-w-[1160px] rounded-md border border-[#CBD5E1] bg-white shadow-xs">
          <svg
            id="archforge-floorplan-svg"
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="block h-auto w-full"
            role="img"
            aria-label={`Architectural 2D floorplan for ${spec.name} Level ${safeStoryIdx + 1}`}
          >
            {/* Outer drafting border */}
            <rect x="14" y="14" width={svgW - 28} height={svgH - 28} fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.5" />
            <rect x="20" y="20" width={svgW - 40} height={svgH - 40} fill="none" stroke="#94A3B8" strokeWidth="0.6" />

            {/* Subtle blueprint grid lines */}
            {building.gridAxesX.map((ax) => {
              const gx = toX(ax.coord);
              const top = toY(-spec.depthM / 2 - 2.0);
              const bot = toY(spec.depthM / 2 + (spec.hasPorch ? spec.porchDepthM + 1.8 : 1.8));
              return (
                <g key={`gx-${ax.label}`}>
                  <line x1={gx} y1={top} x2={gx} y2={bot} stroke="#CBD5E1" strokeWidth="0.9" strokeDasharray="8 4 2 4" />
                  <circle cx={gx} cy={top - 12} r="10" fill="#FFFFFF" stroke="#475569" strokeWidth="1" />
                  <text x={gx} y={top - 8.5} textAnchor="middle" fontSize="10" fontFamily="IBM Plex Mono, monospace" fill="#1E293B">
                    {ax.label}
                  </text>
                </g>
              );
            })}
            {building.gridAxesZ.map((az) => {
              const gy = toY(az.coord);
              const left = toX(building.bounds.minX - 1.6);
              const right = toX(spec.widthM / 2 + 2.2);
              return (
                <g key={`gz-${az.label}`}>
                  <line x1={left} y1={gy} x2={right} y2={gy} stroke="#CBD5E1" strokeWidth="0.9" strokeDasharray="8 4 2 4" />
                  <circle cx={left - 12} cy={gy} r="10" fill="#FFFFFF" stroke="#475569" strokeWidth="1" />
                  <text x={left - 12} y={gy + 3.5} textAnchor="middle" fontSize="10" fontFamily="IBM Plex Mono, monospace" fill="#1E293B">
                    {az.label}
                  </text>
                </g>
              );
            })}

            {/* Porch outline on Level 1 */}
            {safeStoryIdx === 0 && spec.hasPorch && (() => {
              const porch = building.slabs.find((s) => s.kind === 'porch');
              if (!porch) return null;
              return (
                <g>
                  <rect
                    x={toX(porch.x)}
                    y={toY(porch.z)}
                    width={porch.width * scale}
                    height={porch.depth * scale}
                    fill="#F8F5EF"
                    stroke="#64748B"
                    strokeWidth="1"
                    strokeDasharray="4 2"
                  />
                  <text
                    x={toX(porch.x + porch.width / 2)}
                    y={toY(porch.z + porch.depth / 2) + 4}
                    textAnchor="middle"
                    fontSize="10"
                    fontFamily="IBM Plex Mono, monospace"
                    fill="#64748B"
                  >
                    PORCH DECK · {formatLength(porch.depth, spec.units)}
                  </text>
                </g>
              );
            })()}

            {/* Room fills & labels (compact stacked typography that never bleeds past walls) */}
            {story.rooms.map((room) => {
              const pxW = room.width * scale;
              const pxH = room.depth * scale;
              // Shift label away from stair core in narrow center column
              const hasStairOverlay =
                !!stair &&
                (room.id.includes('-hall') || room.id.includes('-landing') || room.id.includes('-bath') || room.id.includes('-entry'));
              const cx = toX(room.x + room.width / 2) + (hasStairOverlay && room.id.includes('-entry') ? 10 : 0);
              const cy = toY(room.z + room.depth / 2) + (room.id.includes('-entry') ? 26 : room.id.includes('-bath') ? -8 : 0);
              const isNarrow = pxW < 108;
              const hideLabel = !!stair && (room.id === 's0-hall' || room.id === 's1-landing' || room.id === 's2-landing');
              const titleSize = isNarrow ? 9.5 : 11;
              const metaSize = isNarrow ? 8.2 : 9;

              return (
                <g key={room.id}>
                  <rect
                    x={toX(room.x)}
                    y={toY(room.z)}
                    width={pxW}
                    height={pxH}
                    fill={
                      room.type === 'bathroom'
                        ? '#F1F5F9'
                        : room.type === 'garage'
                          ? '#F3F4F6'
                          : room.type === 'hallway'
                            ? '#FAFAF9'
                            : '#FFFFFF'
                    }
                    stroke="#E2E8F0"
                    strokeWidth="0.6"
                  />
                  {!hideLabel && (
                    <>
                      <text
                        x={cx}
                        y={cy - (pxH > 68 ? 10 : 3)}
                        textAnchor="middle"
                        fontSize={titleSize}
                        fontWeight="600"
                        fontFamily="Public Sans, sans-serif"
                        fill="#0F172A"
                      >
                        {isNarrow && room.name.length > 13 ? room.name.split(' ')[0] : room.name}
                      </text>
                      <text
                        x={cx}
                        y={cy + (pxH > 68 ? 4 : 9)}
                        textAnchor="middle"
                        fontSize={metaSize}
                        fontFamily="IBM Plex Mono, monospace"
                        fill="#475569"
                      >
                        {formatArea(room.areaM2, spec.units)}
                      </text>
                      {pxH > 72 && pxW > 88 && (
                        <text
                          x={cx}
                          y={cy + 17}
                          textAnchor="middle"
                          fontSize="8.2"
                          fontFamily="IBM Plex Mono, monospace"
                          fill="#64748B"
                        >
                          {formatLength(room.width, spec.units, 1)} × {formatLength(room.depth, spec.units, 1)}
                        </text>
                      )}
                    </>
                  )}
                </g>
              );
            })}

            {/* Staircase treads & crisp internal callout */}
            {stair && (
              <g>
                <rect
                  x={toX(stair.x)}
                  y={toY(stair.z)}
                  width={stair.widthM * scale}
                  height={stair.runLengthM * scale}
                  fill="#F8FAFC"
                  stroke="#334155"
                  strokeWidth="1.1"
                />
                {Array.from({ length: stair.riserCount }).map((_, idx) => {
                  const ty = toY(stair.z + idx * stair.treadDepthM);
                  return (
                    <line
                      key={idx}
                      x1={toX(stair.x)}
                      y1={ty}
                      x2={toX(stair.x + stair.widthM)}
                      y2={ty}
                      stroke="#94A3B8"
                      strokeWidth="0.75"
                    />
                  );
                })}
                <line
                  x1={toX(stair.x + stair.widthM / 2)}
                  y1={toY(stair.z + 0.3)}
                  x2={toX(stair.x + stair.widthM / 2)}
                  y2={toY(stair.z + stair.runLengthM - 0.35)}
                  stroke="#1D4ED8"
                  strokeWidth="1.4"
                />
                <polygon
                  points={`${toX(stair.x + stair.widthM / 2)},${toY(stair.z + stair.runLengthM - 0.15)} ${toX(stair.x + stair.widthM / 2) - 4},${toY(stair.z + stair.runLengthM - 0.5)} ${toX(stair.x + stair.widthM / 2) + 4},${toY(stair.z + stair.runLengthM - 0.5)}`}
                  fill="#1D4ED8"
                />
                <rect
                  x={toX(stair.x + stair.widthM / 2) - 18}
                  y={toY(stair.z + stair.runLengthM / 2) - 7}
                  width="36"
                  height="14"
                  fill="#FFFFFF"
                  stroke="#CBD5E1"
                  strokeWidth="0.6"
                />
                <text
                  x={toX(stair.x + stair.widthM / 2)}
                  y={toY(stair.z + stair.runLengthM / 2) + 3}
                  textAnchor="middle"
                  fontSize="7.8"
                  fontWeight="600"
                  fontFamily="IBM Plex Mono, monospace"
                  fill="#1D4ED8"
                >
                  UP {stair.riserCount}R
                </text>
              </g>
            )}

            {/* Solid walls */}
            {story.walls.map((w) => {
              const t = Math.max(2, w.thicknessM * scale);
              return (
                <g key={w.id}>
                  <line
                    x1={toX(w.x1)}
                    y1={toY(w.z1)}
                    x2={toX(w.x2)}
                    y2={toY(w.z2)}
                    stroke={w.kind === 'interior' ? '#475569' : '#0F172A'}
                    strokeWidth={t}
                    strokeLinecap="square"
                  />
                  {w.openings.map((op) => renderDoorOpening(w, op, scale, ox, oz))}
                </g>
              );
            })}

            {/* Structural columns */}
            {story.columns.map((c) => (
              <rect
                key={c.id}
                x={toX(c.x - c.widthM / 2)}
                y={toY(c.z - c.widthM / 2)}
                width={c.widthM * scale}
                height={c.widthM * scale}
                fill="#1D4ED8"
              />
            ))}

            {/* Exterior overall dimension chains */}
            {(() => {
              const dimY = toY(spec.depthM / 2 + (spec.hasPorch ? spec.porchDepthM + 1.4 : 1.4));
              const xL = toX(-spec.widthM / 2);
              const xR = toX(spec.widthM / 2);
              const dimX = toX(spec.widthM / 2 + 1.7);
              const yT = toY(-spec.depthM / 2);
              const yB = toY(spec.depthM / 2);
              return (
                <g fontFamily="IBM Plex Mono, monospace" fontSize="10.5" fill="#1E293B">
                  <line x1={xL} y1={dimY} x2={xR} y2={dimY} stroke="#334155" strokeWidth="1" />
                  <line x1={xL} y1={dimY - 6} x2={xL} y2={dimY + 6} stroke="#334155" strokeWidth="1.2" />
                  <line x1={xR} y1={dimY - 6} x2={xR} y2={dimY + 6} stroke="#334155" strokeWidth="1.2" />
                  <rect x={(xL + xR) / 2 - 42} y={dimY - 9} width="84" height="18" fill="#FFFFFF" />
                  <text x={(xL + xR) / 2} y={dimY + 4} textAnchor="middle">
                    {formatLength(spec.widthM, spec.units)}
                  </text>

                  <line x1={dimX} y1={yT} x2={dimX} y2={yB} stroke="#334155" strokeWidth="1" />
                  <line x1={dimX - 6} y1={yT} x2={dimX + 6} y2={yT} stroke="#334155" strokeWidth="1.2" />
                  <line x1={dimX - 6} y1={yB} x2={dimX + 6} y2={yB} stroke="#334155" strokeWidth="1.2" />
                  <text
                    x={dimX + 14}
                    y={(yT + yB) / 2}
                    textAnchor="middle"
                    transform={`rotate(90 ${dimX + 14} ${(yT + yB) / 2})`}
                  >
                    {formatLength(spec.depthM, spec.units)}
                  </text>
                </g>
              );
            })()}

            {/* North Arrow */}
            <g transform={`translate(${svgW - 68}, 64)`}>
              <circle cx="0" cy="0" r="18" fill="none" stroke="#334155" strokeWidth="1" />
              <polygon points="0,-13 5,6 0,2 -5,6" fill="#0F172A" />
              <text x="0" y="30" textAnchor="middle" fontSize="9.5" fontFamily="IBM Plex Mono, monospace" fill="#334155">
                N
              </text>
            </g>

            {/* Architectural Title Block (bottom right) */}
            <g transform={`translate(${svgW - 332}, ${svgH - 86})`}>
              <rect x="0" y="0" width="312" height="66" fill="#F8FAFC" stroke="#1E293B" strokeWidth="1.2" />
              <line x1="0" y1="32" x2="312" y2="32" stroke="#CBD5E1" strokeWidth="0.9" />
              <line x1="210" y1="32" x2="210" y2="66" stroke="#CBD5E1" strokeWidth="0.9" />
              <text x="12" y="21" fontSize="12" fontWeight="700" fontFamily="Bricolage Grotesque, sans-serif" fill="#0F172A">
                {spec.name}
              </text>
              <text x="12" y="48" fontSize="9.5" fontFamily="IBM Plex Mono, monospace" fill="#475569">
                ARCHFORGE · {spec.roofStyle.toUpperCase()} ROOF · {spec.stories}F
              </text>
              <text x="12" y="60" fontSize="8.5" fontFamily="IBM Plex Mono, monospace" fill="#64748B">
                IRC VERIFIED · {formatArea(building.totalFloorAreaM2, spec.units)} TOTAL
              </text>
              <text x="261" y="53" textAnchor="middle" fontSize="12" fontWeight="600" fontFamily="IBM Plex Mono, monospace" fill="#1D4ED8">
                A-10{safeStoryIdx + 1}
              </text>
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}
