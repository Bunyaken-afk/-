import { useMemo, useState } from 'react';
import {
  Compass,
  Home,
  Layers,
  MapPin,
  Mountain,
  Route,
  TrainFront,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import type { MapFocusItem, MunicipalityProfile } from '../types/municipality';

interface MunicipalMapProps {
  profile: MunicipalityProfile;
  focusItem: MapFocusItem | null;
  onSelectFocus: (item: MapFocusItem) => void;
}

function buildSmoothLinePath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i === 0 ? i : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

const DISTRICT_COLORS: Record<string, string> = {
  downtown: '#D97706',
  residential: '#65A30D',
  industrial: '#64748B',
  rural: '#16A34A',
  port: '#0284C7',
  resort: '#0D9488',
};

const DISTRICT_LABELS: Record<string, string> = {
  downtown: '中心市街地',
  residential: '住宅エリア',
  industrial: '産業・工業拠点',
  rural: '農林・田園地域',
  port: '港湾エリア',
  resort: '観光・保養地',
};

const DENSITY_LABELS: Record<string, string> = {
  dense: '高密市街地住宅',
  suburban: '郊外・団地住宅',
  rural: '集落・散居住宅',
};

export function MunicipalMap({ profile, focusItem, onSelectFocus }: MunicipalMapProps) {
  const [zoom, setZoom] = useState<number>(1);
  const [showContours, setShowContours] = useState(true);
  const [showHouses, setShowHouses] = useState(true);
  const [showRailways, setShowRailways] = useState(true);
  const [showRoads, setShowRoads] = useState(true);
  const [showDistricts, setShowDistricts] = useState(true);
  const [showTourism, setShowTourism] = useState(true);
  const [showNeighbors, setShowNeighbors] = useState(true);

  const { mapData, railways, tourism, identity } = profile;
  const contourLines = mapData.contourLines ?? [];
  const residentialAreas = mapData.residentialAreas ?? [];
  const neighbors = mapData.neighbors ?? [];

  // Batch all contours into just 2 SVG <path> elements for fast rasterization
  const { regularContourPath, indexContourPath, contourLabels } = useMemo(() => {
    const regularParts: string[] = [];
    const indexParts: string[] = [];
    const labels: Array<{ elevationM: number; labelX: number; labelY: number }> = [];
    for (const cl of contourLines) {
      if (cl.isIndex) {
        indexParts.push(cl.pathD);
        if (labels.length < 4) {
          labels.push({ elevationM: cl.elevationM, labelX: cl.labelX, labelY: cl.labelY });
        }
      } else {
        regularParts.push(cl.pathD);
      }
    }
    return {
      regularContourPath: regularParts.join(' '),
      indexContourPath: indexParts.join(' '),
      contourLabels: labels,
    };
  }, [contourLines]);

  const outsideTerritoryPathD = useMemo(() => {
    return mapData.boundaryPathD ? `M0 0H1000V700H0Z ${mapData.boundaryPathD}` : '';
  }, [mapData.boundaryPathD]);

  const allStations = railways.lines.flatMap((line) => line.stations);

  const focusCoords = (() => {
    if (!focusItem) return null;
    if (focusItem.kind === 'station') return { x: focusItem.station.x, y: focusItem.station.y };
    if (focusItem.kind === 'spot') return { x: focusItem.spot.x, y: focusItem.spot.y };
    if (focusItem.kind === 'district') return { x: focusItem.district.x, y: focusItem.district.y };
    if (focusItem.kind === 'mountain') return { x: focusItem.mountain.x, y: focusItem.mountain.y };
    if (focusItem.kind === 'residential') return { x: focusItem.area.x, y: focusItem.area.y };
    if (focusItem.kind === 'neighbor') return { x: focusItem.neighbor.edgeX, y: focusItem.neighbor.edgeY };
    return null;
  })();

  const viewWidth = 1000 / zoom;
  const viewHeight = 700 / zoom;
  const centerX = focusCoords && zoom > 1 ? focusCoords.x : 500;
  const centerY = focusCoords && zoom > 1 ? focusCoords.y : 350;
  const vx = Math.max(0, Math.min(1000 - viewWidth, centerX - viewWidth / 2));
  const vy = Math.max(0, Math.min(700 - viewHeight, centerY - viewHeight / 2));

  const findNearestStation = (tx: number, ty: number) => {
    if (allStations.length === 0) return null;
    return allStations.reduce((best, cur) =>
      Math.hypot(cur.x - tx, cur.y - ty) < Math.hypot(best.x - tx, best.y - ty) ? cur : best
    );
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E4DFD6]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 text-xs text-[#78716C] mr-1">
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            <span>表示:</span>
          </span>
          {[
            { label: '等高線', active: showContours, toggle: () => setShowContours((v) => !v) },
            { label: '住宅・街区', active: showHouses, toggle: () => setShowHouses((v) => !v) },
            { label: '鉄道路線', active: showRailways, toggle: () => setShowRailways((v) => !v) },
            { label: '主要道路', active: showRoads, toggle: () => setShowRoads((v) => !v) },
            { label: '地区・山岳', active: showDistricts, toggle: () => setShowDistricts((v) => !v) },
            { label: '観光名所', active: showTourism, toggle: () => setShowTourism((v) => !v) },
            { label: '隣町接続', active: showNeighbors, toggle: () => setShowNeighbors((v) => !v) },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.toggle}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                item.active
                  ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                  : 'bg-white text-[#57534E] border-[#D6D1C7] hover:text-[#1C1917]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.3).toFixed(1))))}
            className="p-2 bg-white border border-[#D6D1C7] rounded-md text-[#44403C] hover:bg-[#F5F2EB] transition-colors cursor-pointer"
            aria-label="地図を拡大"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(1, Number((z - 0.3).toFixed(1))))}
            className="p-2 bg-white border border-[#D6D1C7] rounded-md text-[#44403C] hover:bg-[#F5F2EB] transition-colors cursor-pointer"
            aria-label="地図を縮小"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="inline-flex items-center gap-1 px-2.5 py-2 bg-white border border-[#D6D1C7] rounded-md text-xs font-medium text-[#44403C] hover:bg-[#F5F2EB] transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>全体</span>
          </button>
        </div>
      </div>

      {/* Main Split: Map Canvas + Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 relative border border-[#D6D1C7] rounded-lg overflow-hidden bg-[#F5F1E6]">
          <svg
            viewBox={`${vx} ${vy} ${viewWidth} ${viewHeight}`}
            className="w-full h-auto block select-none"
            role="img"
            aria-label={`${identity.fullName}の地形・住宅・鉄道路線図`}
          >
            <defs>
              {/* Hatching pattern for neighboring municipalities outside the municipal border */}
              <pattern
                id="neighbor-hatch"
                width="10"
                height="10"
                patternTransform="rotate(45 0 0)"
                patternUnits="userSpaceOnUse"
              >
                <line x1="0" y1="0" x2="0" y2="10" stroke="#B7B0A1" strokeWidth="1" strokeOpacity="0.45" />
              </pattern>

              {/* Lightweight vector clipPath (no alpha mask rasterization) for exterior territory */}
              {outsideTerritoryPathD && (
                <clipPath id="outside-territory-clip">
                  <path d={outsideTerritoryPathD} clipRule="evenodd" />
                </clipPath>
              )}
            </defs>

            {/* Base warm paper background (bright inside municipality territory) */}
            <rect x="0" y="0" width="1000" height="700" fill="#FAF6EB" />

            {/* Subtle cartographic grid lines */}
            <g stroke="#E9E3D5" strokeWidth="1">
              {[200, 400, 600, 800].map((gx) => (
                <line key={`gx-${gx}`} x1={gx} y1={0} x2={gx} y2={700} />
              ))}
              {[175, 350, 525].map((gy) => (
                <line key={`gy-${gy}`} x1={0} y1={gy} x2={1000} y2={gy} />
              ))}
            </g>

            {/* Lightweight Topographic Contour Lines across the land territory (batched into 2 paths) */}
            {showContours && (
              <g className="pointer-events-none">
                {regularContourPath && (
                  <path
                    d={regularContourPath}
                    fill="none"
                    stroke="#B88E65"
                    strokeWidth="0.72"
                    strokeOpacity="0.36"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}
                {indexContourPath && (
                  <path
                    d={indexContourPath}
                    fill="none"
                    stroke="#B88E65"
                    strokeWidth="1.35"
                    strokeOpacity="0.6"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}
                {contourLabels.map((cl, idx) => (
                  <text
                    key={`clbl-${idx}`}
                    x={cl.labelX}
                    y={cl.labelY}
                    textAnchor="middle"
                    className="fill-[#8C6440] text-[8.5px] font-mono"
                  >
                    {cl.elevationM}m
                  </text>
                ))}
              </g>
            )}

            {/* Water bodies: Seas & Lakes (drawn opaque on top of contours so no mask is needed) */}
            {mapData.waterBodies
              .filter((w) => w.kind === 'sea' || w.kind === 'lake')
              .map((water, idx) => (
                <g key={`water-poly-${idx}`}>
                  <path
                    d={water.pathD}
                    fill="#D5E6EE"
                    stroke="#8BB7CD"
                    strokeWidth="1.5"
                  />
                  <text
                    x={water.labelX}
                    y={water.labelY}
                    textAnchor="middle"
                    className="fill-[#2C5E7A] text-[13px] font-serif tracking-widest"
                  >
                    {water.name}
                  </text>
                </g>
              ))}

            {/* Exterior Neighboring Municipalities Territory Overlay (市域外の隣町エリアを明示) */}
            {showNeighbors && outsideTerritoryPathD && (
              <g className="pointer-events-none">
                <path
                  d={outsideTerritoryPathD}
                  fill="#DED9CC"
                  fillOpacity="0.58"
                  fillRule="evenodd"
                />
                <path
                  d={outsideTerritoryPathD}
                  fill="url(#neighbor-hatch)"
                  fillRule="evenodd"
                />
                {/* Inter-neighbor dividing borders radiating outward from municipal border */}
                {neighbors.length >= 2 && (
                  <g clipPath="url(#outside-territory-clip)">
                    {(() => {
                      const sorted = [...neighbors].sort(
                        (a, b) =>
                          Math.atan2(a.edgeY - 350, a.edgeX - 500) -
                          Math.atan2(b.edgeY - 350, b.edgeX - 500)
                      );
                      return sorted.map((nb, idx) => {
                        const next = sorted[(idx + 1) % sorted.length];
                        const a1 = Math.atan2(nb.edgeY - 350, nb.edgeX - 500);
                        let a2 = Math.atan2(next.edgeY - 350, next.edgeX - 500);
                        if (a2 <= a1) a2 += Math.PI * 2;
                        const midAngle = (a1 + a2) / 2;
                        const x1 = 500 + Math.cos(midAngle) * 180;
                        const y1 = 350 + Math.sin(midAngle) * 140;
                        const x2 = 500 + Math.cos(midAngle) * 760;
                        const y2 = 350 + Math.sin(midAngle) * 760;
                        return (
                          <line
                            key={`nb-div-${idx}`}
                            x1={x1}
                            y1={y1}
                            x2={x2}
                            y2={y2}
                            stroke="#78716C"
                            strokeWidth="1.2"
                            strokeDasharray="6 4"
                            strokeOpacity="0.55"
                          />
                        );
                      });
                    })()}
                  </g>
                )}
              </g>
            )}

            {/* Municipal Administrative Boundary (市町村境界線：二重ハイライト＋一点鎖線) */}
            {showNeighbors && mapData.boundaryPathD && (
              <g>
                <path
                  d={mapData.boundaryPathD}
                  fill="none"
                  stroke="#D97706"
                  strokeWidth="7"
                  strokeOpacity="0.18"
                />
                <path
                  d={mapData.boundaryPathD}
                  fill="none"
                  stroke="#292524"
                  strokeWidth="2.2"
                  strokeDasharray="14 4 2 4"
                  strokeOpacity="0.82"
                />
              </g>
            )}

            {/* Rivers */}
            {mapData.waterBodies
              .filter((w) => w.kind === 'river')
              .map((river, idx) => (
                <g key={`river-${idx}`}>
                  <path
                    d={river.pathD}
                    fill="none"
                    stroke="#A6CEE3"
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity="0.85"
                  />
                  <path
                    d={river.pathD}
                    fill="none"
                    stroke="#6BAED6"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <text
                    x={river.labelX}
                    y={river.labelY - 10}
                    textAnchor="middle"
                    className="fill-[#2C5E7A] text-[11px] font-serif"
                  >
                    {river.name}
                  </text>
                </g>
              ))}

            {/* Residential Areas & House Footprints (住宅・街区) */}
            {showHouses &&
              residentialAreas.map((area, aIdx) => {
                const isFocused =
                  focusItem?.kind === 'residential' && focusItem.area.name === area.name;
                return (
                  <g
                    key={`res-${aIdx}`}
                    className="cursor-pointer"
                    onClick={() => onSelectFocus({ kind: 'residential', area })}
                  >
                    <circle
                      cx={area.x}
                      cy={area.y}
                      r={area.radius}
                      fill="#E9DFC8"
                      fillOpacity={isFocused ? 0.55 : 0.28}
                      stroke={isFocused ? '#9A3412' : '#D6C8AC'}
                      strokeWidth={isFocused ? 1.5 : 0.8}
                      strokeDasharray="3 3"
                    />
                    {area.houses.map((house, hIdx) => (
                      <rect
                        key={`h-${aIdx}-${hIdx}`}
                        x={house.x - house.w / 2}
                        y={house.y - house.h / 2}
                        width={house.w}
                        height={house.h}
                        rx="0.6"
                        transform={`rotate(${house.rot} ${house.x} ${house.y})`}
                        fill={
                          area.density === 'dense'
                            ? '#B08968'
                            : area.density === 'suburban'
                              ? '#C2A382'
                              : '#A68A64'
                        }
                        fillOpacity="0.82"
                        stroke="#6F523B"
                        strokeWidth="0.55"
                      />
                    ))}
                  </g>
                );
              })}

            {/* District Zones */}
            {showDistricts &&
              mapData.districts.map((dist, idx) => {
                const color = DISTRICT_COLORS[dist.kind] || '#78716C';
                const isFocused =
                  focusItem?.kind === 'district' && focusItem.district.name === dist.name;
                return (
                  <g
                    key={`dist-${idx}`}
                    className="cursor-pointer"
                    onClick={() => onSelectFocus({ kind: 'district', district: dist })}
                  >
                    <circle
                      cx={dist.x}
                      cy={dist.y}
                      r={dist.radius}
                      fill={color}
                      fillOpacity={isFocused ? 0.16 : 0.07}
                      stroke={color}
                      strokeOpacity={isFocused ? 0.75 : 0.28}
                      strokeWidth={isFocused ? 1.8 : 1}
                      strokeDasharray={dist.kind === 'downtown' ? undefined : '5 4'}
                    />
                    <text
                      x={dist.x}
                      y={dist.y - dist.radius + 16}
                      textAnchor="middle"
                      className="fill-[#44403C] text-[11px] font-semibold tracking-wider"
                      style={{ paintOrder: 'stroke', stroke: '#F5F1E6', strokeWidth: 3 }}
                    >
                      {dist.name}
                    </text>
                  </g>
                );
              })}

            {/* Mountains */}
            {showDistricts &&
              mapData.mountains.map((m, idx) => {
                const isFocused =
                  focusItem?.kind === 'mountain' && focusItem.mountain.name === m.name;
                return (
                  <g
                    key={`mtn-${idx}`}
                    className="cursor-pointer"
                    onClick={() => onSelectFocus({ kind: 'mountain', mountain: m })}
                  >
                    <polygon
                      points={`${m.x},${m.y - 10} ${m.x + 8.5},${m.y + 6} ${m.x - 8.5},${m.y + 6}`}
                      fill={isFocused ? '#1E3A8A' : '#4D6B3C'}
                      stroke="#FFFFFF"
                      strokeWidth="1"
                    />
                    <text
                      x={m.x}
                      y={m.y + 21}
                      textAnchor="middle"
                      className="fill-[#3B5230] text-[11px] font-medium"
                      style={{ paintOrder: 'stroke', stroke: '#F5F1E6', strokeWidth: 3 }}
                    >
                      {m.name} ({m.elevationM}m)
                    </text>
                  </g>
                );
              })}

            {/* Neighbor Connection Spurs & Outer Territory Labels (隣接市町村と境界接続) */}
            {showNeighbors &&
              neighbors.map((nb, idx) => {
                const nearest = findNearestStation(nb.edgeX, nb.edgeY);
                const isFocused =
                  focusItem?.kind === 'neighbor' && focusItem.neighbor.name === nb.name;
                const boxW = Math.max(106, nb.name.length * 13 + 38);
                const clampedBoxX = Math.max(6, Math.min(1000 - boxW - 6, nb.edgeX - boxW / 2));
                const clampedBoxY = Math.max(6, Math.min(666, nb.edgeY - 14));

                return (
                  <g
                    key={`nb-${idx}`}
                    className="cursor-pointer"
                    onClick={() => onSelectFocus({ kind: 'neighbor', neighbor: nb })}
                  >
                    {nearest && (
                      <line
                        x1={nearest.x}
                        y1={nearest.y}
                        x2={nb.edgeX}
                        y2={nb.edgeY}
                        stroke={isFocused ? '#1E3A8A' : '#57534E'}
                        strokeWidth={isFocused ? 2.2 : 1.4}
                        strokeDasharray="5 4"
                        strokeOpacity="0.7"
                      />
                    )}
                    <rect
                      x={clampedBoxX}
                      y={clampedBoxY}
                      width={boxW}
                      height={26}
                      rx="4"
                      fill={isFocused ? '#1E3A8A' : '#FFFFFF'}
                      fillOpacity="0.96"
                      stroke={isFocused ? '#1E3A8A' : '#78716C'}
                      strokeWidth="1.2"
                    />
                    <text
                      x={clampedBoxX + boxW / 2}
                      y={clampedBoxY + 16.5}
                      textAnchor="middle"
                      className={`text-[11px] font-serif font-semibold tracking-wide ${
                        isFocused ? 'fill-white' : 'fill-[#1C1917]'
                      }`}
                    >
                      {nb.direction} · {nb.name}
                    </text>
                  </g>
                );
              })}

            {/* Major Roads */}
            {showRoads &&
              mapData.roads.map((road, idx) => {
                const isExpressway = road.kind === 'expressway';
                return (
                  <g key={`road-${idx}`}>
                    <path
                      d={road.pathD}
                      fill="none"
                      stroke={isExpressway ? '#15803D' : '#D97706'}
                      strokeWidth={isExpressway ? 4.5 : 2.5}
                      strokeOpacity={0.6}
                      strokeLinecap="round"
                    />
                    {isExpressway && (
                      <path
                        d={road.pathD}
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="1"
                        strokeDasharray="6 6"
                        strokeOpacity={0.85}
                      />
                    )}
                  </g>
                );
              })}

            {/* Railway Lines */}
            {showRailways &&
              railways.lines.map((line) => {
                const pathD = buildSmoothLinePath(line.stations);
                if (!pathD) return null;
                return (
                  <g key={line.id}>
                    <path
                      d={pathD}
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth="6.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity="0.88"
                    />
                    <path
                      d={pathD}
                      fill="none"
                      stroke={line.color}
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                );
              })}

            {/* Railway Stations */}
            {showRailways &&
              railways.lines.map((line) =>
                line.stations.map((st, sIdx) => {
                  const isFocused =
                    focusItem?.kind === 'station' &&
                    focusItem.station.name === st.name &&
                    focusItem.lineName === line.name;
                  return (
                    <g
                      key={`${line.id}-${st.stationNumber}-${sIdx}`}
                      className="cursor-pointer"
                      onClick={() =>
                        onSelectFocus({
                          kind: 'station',
                          lineName: line.name,
                          lineColor: line.color,
                          station: st,
                        })
                      }
                    >
                      {isFocused && (
                        <circle
                          cx={st.x}
                          cy={st.y}
                          r={14}
                          fill={line.color}
                          fillOpacity="0.2"
                        />
                      )}
                      <circle
                        cx={st.x}
                        cy={st.y}
                        r={st.isMajor ? 6.5 : 4.5}
                        fill="#FFFFFF"
                        stroke={line.color}
                        strokeWidth={st.isMajor ? 3 : 2.2}
                      />
                      <rect
                        x={st.x - st.name.length * 5.5 - 6}
                        y={st.y + 9}
                        width={st.name.length * 11 + 12}
                        height={17}
                        rx="3"
                        fill="#FFFFFF"
                        fillOpacity="0.9"
                        stroke={isFocused ? line.color : '#E4DFD6'}
                        strokeWidth="0.8"
                      />
                      <text
                        x={st.x}
                        y={st.y + 21}
                        textAnchor="middle"
                        className="fill-[#1C1917] text-[10.5px] font-semibold"
                      >
                        {st.name}
                      </text>
                    </g>
                  );
                })
              )}

            {/* Tourist Spots */}
            {showTourism &&
              tourism.spots.map((spot, idx) => {
                const isFocused = focusItem?.kind === 'spot' && focusItem.spot.id === spot.id;
                return (
                  <g
                    key={spot.id}
                    className="cursor-pointer"
                    onClick={() => onSelectFocus({ kind: 'spot', spot })}
                  >
                    {isFocused && (
                      <circle cx={spot.x} cy={spot.y} r={17} fill="#9A3412" fillOpacity="0.2" />
                    )}
                    <circle
                      cx={spot.x}
                      cy={spot.y}
                      r={10}
                      fill={isFocused ? '#9A3412' : '#B45309'}
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                    <text
                      x={spot.x}
                      y={spot.y + 3.5}
                      textAnchor="middle"
                      className="fill-white text-[10px] font-mono font-semibold"
                    >
                      {idx + 1}
                    </text>
                    <text
                      x={spot.x}
                      y={spot.y - 14}
                      textAnchor="middle"
                      className="fill-[#78350F] text-[10.5px] font-semibold"
                      style={{ paintOrder: 'stroke', stroke: '#F5F1E6', strokeWidth: 3 }}
                    >
                      {spot.name}
                    </text>
                  </g>
                );
              })}

            {/* Compass Rose & Scale Bar */}
            <g transform="translate(938, 66)">
              <circle cx="0" cy="0" r="19" fill="#FFFFFF" fillOpacity="0.88" stroke="#D6D1C7" strokeWidth="1" />
              <polygon points="0,-13 4,0 0,-3 -4,0" fill="#9A3412" />
              <polygon points="0,13 4,0 0,3 -4,0" fill="#78716C" />
              <text x="0" y="-22" textAnchor="middle" className="fill-[#57534E] text-[9px] font-mono font-semibold">
                N
              </text>
            </g>

            <g transform="translate(26, 668)">
              <rect x="-8" y="-18" width="136" height="28" rx="4" fill="#FFFFFF" fillOpacity="0.88" stroke="#D6D1C7" strokeWidth="0.8" />
              <line x1="0" y1="0" x2="100" y2="0" stroke="#1C1917" strokeWidth="1.5" />
              <line x1="0" y1="-4" x2="0" y2="4" stroke="#1C1917" strokeWidth="1.5" />
              <line x1="50" y1="-3" x2="50" y2="3" stroke="#1C1917" strokeWidth="1" />
              <line x1="100" y1="-4" x2="100" y2="4" stroke="#1C1917" strokeWidth="1.5" />
              <text x="50" y="-6" textAnchor="middle" className="fill-[#57534E] text-[9px] font-mono">
                0 — 2.5 — 5 km
              </text>
            </g>
          </svg>

          {/* Subtle map legend strip */}
          <div className="px-4 py-2.5 bg-white/95 border-t border-[#E4DFD6] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#57534E]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-2.5 bg-[#FAF6EB] border border-[#292524] inline-block" />
              <span>自市町村域</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-2.5 bg-[#DED9CC] border border-[#A8A29E] inline-block" />
              <span>隣接市町村域</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-[#B88E65] inline-block" />
              <span>等高線（全域）</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2 bg-[#B08968] border border-[#6F523B] inline-block" />
              <span>住宅・建物</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-[#1D4ED8] inline-block" />
              <span>鉄道</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 border-t-2 border-dashed border-[#292524] inline-block" />
              <span>市町村界</span>
            </span>
            <span className="ml-auto text-[11px] text-[#78716C]">{mapData.compassNote}</span>
          </div>
        </div>

        {/* Map Inspector Side Panel */}
        <div className="lg:col-span-4 border border-[#E4DFD6] bg-white rounded-lg p-5 flex flex-col justify-between gap-5">
          {focusItem ? (
            <div className="space-y-4">
              <div className="pb-3 border-b border-[#EFECE5]">
                <div className="flex items-center gap-2 text-xs text-[#78716C]">
                  {focusItem.kind === 'station' && (
                    <>
                      <TrainFront className="w-3.5 h-3.5" style={{ color: focusItem.lineColor }} />
                      <span>{focusItem.lineName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{focusItem.station.stationNumber}</span>
                    </>
                  )}
                  {focusItem.kind === 'spot' && (
                    <>
                      <MapPin className="w-3.5 h-3.5 text-[#9A3412]" />
                      <span>観光名所</span>
                      <span aria-hidden="true">·</span>
                      <span>{focusItem.spot.category}</span>
                    </>
                  )}
                  {focusItem.kind === 'district' && (
                    <>
                      <Compass className="w-3.5 h-3.5 text-[#1E3A8A]" />
                      <span>主要地区</span>
                      <span aria-hidden="true">·</span>
                      <span>{DISTRICT_LABELS[focusItem.district.kind] || 'エリア'}</span>
                    </>
                  )}
                  {focusItem.kind === 'mountain' && (
                    <>
                      <Mountain className="w-3.5 h-3.5 text-[#14532D]" />
                      <span>山岳・等高線</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">標高 {focusItem.mountain.elevationM}m</span>
                    </>
                  )}
                  {focusItem.kind === 'residential' && (
                    <>
                      <Home className="w-3.5 h-3.5 text-[#9A3412]" />
                      <span>住宅街区</span>
                      <span aria-hidden="true">·</span>
                      <span>{DENSITY_LABELS[focusItem.area.density] || '住宅地'}</span>
                    </>
                  )}
                  {focusItem.kind === 'neighbor' && (
                    <>
                      <Route className="w-3.5 h-3.5 text-[#1E3A8A]" />
                      <span>隣接自治体との接続</span>
                      <span aria-hidden="true">·</span>
                      <span>{focusItem.neighbor.direction}方面</span>
                    </>
                  )}
                </div>

                <h4 className="font-serif text-xl font-semibold text-[#1C1917] mt-1.5">
                  {focusItem.kind === 'station' && `${focusItem.station.name}駅`}
                  {focusItem.kind === 'spot' && focusItem.spot.name}
                  {focusItem.kind === 'district' && focusItem.district.name}
                  {focusItem.kind === 'mountain' && focusItem.mountain.name}
                  {focusItem.kind === 'residential' && focusItem.area.name}
                  {focusItem.kind === 'neighbor' && focusItem.neighbor.name}
                </h4>

                {(focusItem.kind === 'station' || focusItem.kind === 'spot' || focusItem.kind === 'district') && (
                  <p className="text-xs text-[#78716C] mt-0.5">
                    {focusItem.kind === 'station' && focusItem.station.reading}
                    {focusItem.kind === 'spot' && focusItem.spot.reading}
                    {focusItem.kind === 'district' && focusItem.district.reading}
                  </p>
                )}
              </div>

              {focusItem.kind === 'station' && (
                <div className="space-y-3 text-sm">
                  <p className="text-[#44403C] leading-relaxed">{focusItem.station.description}</p>
                  <dl className="divide-y divide-[#EFECE5] text-xs pt-2 border-t border-[#EFECE5]">
                    <div className="py-2 flex justify-between">
                      <dt className="text-[#78716C]">1日平均乗降客数</dt>
                      <dd className="font-mono tabular-nums font-medium text-[#1C1917]">
                        {focusItem.station.dailyPassengers.toLocaleString('ja-JP')} 人
                      </dd>
                    </div>
                    <div className="py-2 flex justify-between">
                      <dt className="text-[#78716C]">乗換路線</dt>
                      <dd className="text-[#1C1917]">
                        {focusItem.station.transfers.length > 0
                          ? focusItem.station.transfers.join(' / ')
                          : '単独駅'}
                      </dd>
                    </div>
                  </dl>
                </div>
              )}

              {focusItem.kind === 'spot' && (
                <div className="space-y-3 text-sm">
                  <p className="text-[#44403C] leading-relaxed">{focusItem.spot.description}</p>
                  <div className="p-3 bg-[#FBF9F5] border border-[#E4DFD6] rounded-md text-xs text-[#44403C]">
                    <span className="font-semibold text-[#1C1917]">見どころ：</span>
                    {focusItem.spot.highlight}
                  </div>
                  <dl className="divide-y divide-[#EFECE5] text-xs pt-1">
                    <div className="py-2 flex justify-between gap-2">
                      <dt className="text-[#78716C] shrink-0">アクセス</dt>
                      <dd className="text-[#1C1917] text-right">{focusItem.spot.access}</dd>
                    </div>
                    <div className="py-2 flex justify-between gap-2">
                      <dt className="text-[#78716C] shrink-0">見頃・おすすめ</dt>
                      <dd className="text-[#1C1917] text-right">{focusItem.spot.bestSeason}</dd>
                    </div>
                  </dl>
                </div>
              )}

              {focusItem.kind === 'district' && (
                <p className="text-sm text-[#44403C] leading-relaxed">
                  {focusItem.district.description}
                </p>
              )}

              {focusItem.kind === 'mountain' && (
                <p className="text-sm text-[#44403C] leading-relaxed">
                  {identity.fullName}の自然景観を象徴する標高{' '}
                  <span className="font-mono tabular-nums">{focusItem.mountain.elevationM}m</span>{' '}
                  の峰。周辺の等高線が示す急峻な尾根筋が河川の源流となっています。
                </p>
              )}

              {focusItem.kind === 'residential' && (
                <div className="space-y-3 text-sm">
                  <p className="text-[#44403C] leading-relaxed">{focusItem.area.description}</p>
                  <dl className="divide-y divide-[#EFECE5] text-xs pt-2 border-t border-[#EFECE5]">
                    <div className="py-2 flex justify-between gap-2">
                      <dt className="text-[#78716C] shrink-0">住宅形態</dt>
                      <dd className="text-[#1C1917] text-right">{focusItem.area.housingType}</dd>
                    </div>
                    <div className="py-2 flex justify-between gap-2">
                      <dt className="text-[#78716C] shrink-0">集積密度</dt>
                      <dd className="text-[#1C1917]">
                        {DENSITY_LABELS[focusItem.area.density] || '住宅地'}
                      </dd>
                    </div>
                  </dl>
                </div>
              )}

              {focusItem.kind === 'neighbor' && (
                <div className="space-y-3 text-sm">
                  <p className="text-[#44403C] leading-relaxed">
                    {focusItem.neighbor.relationNote}
                  </p>
                  <dl className="divide-y divide-[#EFECE5] text-xs pt-2 border-t border-[#EFECE5]">
                    <div className="py-2 flex justify-between gap-2">
                      <dt className="text-[#78716C] shrink-0">接続ルート</dt>
                      <dd className="text-[#1C1917] text-right font-medium">
                        {focusItem.neighbor.connectionType}
                      </dd>
                    </div>
                    <div className="py-2 flex justify-between gap-2">
                      <dt className="text-[#78716C] shrink-0">方角</dt>
                      <dd className="text-[#1C1917]">{focusItem.neighbor.direction}境</dd>
                    </div>
                  </dl>
                </div>
              )}
            </div>
          ) : (
            <div className="text-sm text-[#57534E] space-y-3">
              <h4 className="font-serif text-base font-semibold text-[#1C1917]">
                地図ガイド
              </h4>
              <p className="leading-relaxed">
                地図上の駅、住宅エリア、観光名所ピン、山岳、または外縁の隣町ラベルをクリックすると詳細が表示されます。
              </p>
            </div>
          )}

          {/* Quick Jump Lists inside Inspector */}
          <div className="pt-4 border-t border-[#EFECE5] space-y-4">
            {neighbors.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-medium text-[#78716C]">隣接自治体・広域接続</div>
                <div className="flex flex-wrap gap-1.5">
                  {neighbors.map((nb) => {
                    const isSelected =
                      focusItem?.kind === 'neighbor' && focusItem.neighbor.name === nb.name;
                    return (
                      <button
                        key={nb.name}
                        type="button"
                        onClick={() => onSelectFocus({ kind: 'neighbor', neighbor: nb })}
                        className={`px-2.5 py-1 text-xs rounded border transition-colors whitespace-nowrap cursor-pointer ${
                          isSelected
                            ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                            : 'bg-[#FBF9F5] text-[#44403C] border-[#E4DFD6] hover:border-[#1E3A8A]'
                        }`}
                      >
                        {nb.direction} · {nb.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {residentialAreas.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-medium text-[#78716C]">主な住宅街区</div>
                <div className="flex flex-wrap gap-1.5">
                  {residentialAreas.map((ra) => {
                    const isSelected =
                      focusItem?.kind === 'residential' && focusItem.area.name === ra.name;
                    return (
                      <button
                        key={ra.name}
                        type="button"
                        onClick={() => onSelectFocus({ kind: 'residential', area: ra })}
                        className={`px-2.5 py-1 text-xs rounded border transition-colors whitespace-nowrap cursor-pointer ${
                          isSelected
                            ? 'bg-[#9A3412] text-white border-[#9A3412]'
                            : 'bg-[#FBF9F5] text-[#44403C] border-[#E4DFD6] hover:border-[#9A3412]'
                        }`}
                      >
                        {ra.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
