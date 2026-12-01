import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '1mb' }));

const SVG_PATH_PATTERN = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s+-]+$/;

function sanitizeSvgPath(d: unknown): string | null {
  if (typeof d !== 'string') return null;
  const trimmed = d.trim();
  if (!trimmed || trimmed.length > 2500) return null;
  if (!SVG_PATH_PATTERN.test(trimmed)) return null;
  return trimmed;
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

function normalizeHexColor(color: unknown, fallback: string): string {
  if (typeof color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(color.trim())) {
    return color.trim();
  }
  return fallback;
}

function createSeededRng(seedText: string) {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildOrganicClosedPath(points: Array<{ x: number; y: number }>): string {
  if (points.length < 3) return '';
  const n = points.length;
  const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  });
  const start = mid(points[n - 1], points[0]);
  let d = `M ${start.x.toFixed(1)} ${start.y.toFixed(1)}`;
  for (let i = 0; i < n; i++) {
    const curr = points[i];
    const next = points[(i + 1) % n];
    const m = mid(curr, next);
    d += ` Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}, ${m.x.toFixed(1)} ${m.y.toFixed(1)}`;
  }
  return `${d} Z`;
}

function extractPathSamplePoints(pathD: string): Array<{ x: number; y: number }> {
  const nums = pathD.match(/-?\d+(?:\.\d+)?/g);
  if (!nums || nums.length < 2) return [];
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = Number(nums[i]);
    const y = Number(nums[i + 1]);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      pts.push({ x, y });
    }
  }
  return pts;
}

function distPointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function rdpSimplify(
  pts: Array<{ x: number; y: number }>,
  epsilon: number
): Array<{ x: number; y: number }> {
  if (pts.length <= 2) return pts;
  const first = pts[0];
  const last = pts[pts.length - 1];
  let maxDist = 0;
  let index = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distPointToSegment(pts[i].x, pts[i].y, first.x, first.y, last.x, last.y);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > epsilon) {
    const left = rdpSimplify(pts.slice(0, index + 1), epsilon);
    const right = rdpSimplify(pts.slice(index), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

function generateContourLines(
  mountains: Array<{ name: string; elevationM: number; x: number; y: number; radius: number }>,
  waterBodies: Array<{ name: string; kind: string; pathD: string }>,
  terrainType: string,
  seedText: string
) {
  const rng = createSeededRng(`${seedText}-ms-contours`);
  const phaseA = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;
  const phaseC = rng() * Math.PI * 2;

  const riverSegments: Array<Array<{ x: number; y: number }>> = waterBodies
    .filter((w) => w.kind === 'river')
    .map((r) => {
      const pts = extractPathSamplePoints(r.pathD);
      // Subsample dense river paths to keep distance check fast
      return pts.length > 8 ? pts.filter((_, i) => i === 0 || i === pts.length - 1 || i % 2 === 0) : pts;
    })
    .filter((pts) => pts.length >= 2);

  const mtnShapes = mountains.map((m) => ({
    x: m.x,
    y: m.y,
    cosT: Math.cos((rng() - 0.5) * 1.1),
    sinT: Math.sin((rng() - 0.5) * 1.1),
    aspect: 0.72 + rng() * 0.55,
    invSigmaSq: 1 / (m.radius * 1.18 * (m.radius * 1.18)),
    baseHeight: Math.max(120, m.elevationM),
  }));

  // Continuous 2D elevation field E(x, y) over the entire 1000x700 map
  const sampleElevation = (x: number, y: number): number => {
    const nx = x / 1000;
    const ny = y / 700;

    const wave1 = Math.sin(nx * 5.2 + phaseA) * Math.cos(ny * 4.4 + phaseB);
    const wave2 = Math.sin((nx * 1.4 - ny * 1.1) * 7.5 + phaseC) * 0.55;
    const harmonic = (wave1 + wave2 + 1.6) * 24;

    let base = 18 + harmonic;
    if (terrainType === 'coastal') {
      base = Math.max(4, (1 - ny) * 115 + harmonic * 0.75);
    } else if (terrainType === 'basin') {
      const distCenter = Math.hypot((nx - 0.5) * 1.1, (ny - 0.52) * 1.15);
      base = 16 + Math.pow(distCenter, 1.35) * 210 + harmonic * 0.6;
    } else if (terrainType === 'plateau') {
      base = 75 + harmonic * 1.25;
    } else if (terrainType === 'mountain') {
      base = 65 + (1 - ny * 0.45) * 110 + harmonic * 1.35;
    } else if (terrainType === 'island') {
      const distCenter = Math.hypot((nx - 0.5) * 1.25, (ny - 0.5) * 1.35);
      base = Math.max(0, (1 - Math.min(1, distCenter)) * 165 + harmonic * 0.45);
    } else {
      base = 14 + Math.abs(nx - 0.48) * 65 + (1 - ny) * 40 + harmonic * 0.65;
    }

    let mtnContrib = 0;
    for (let i = 0; i < mtnShapes.length; i++) {
      const m = mtnShapes[i];
      const dx = x - m.x;
      const dy = y - m.y;
      const rx = dx * m.cosT - dy * m.sinT;
      const ry = (dx * m.sinT + dy * m.cosT) * m.aspect;
      const d2 = (rx * rx + ry * ry) * m.invSigmaSq;
      if (d2 < 6) {
        mtnContrib += Math.max(0, m.baseHeight - base * 0.4) * Math.exp(-d2 * 0.85);
      }
    }

    let elev = base + mtnContrib;

    for (let rIdx = 0; rIdx < riverSegments.length; rIdx++) {
      const pts = riverSegments[rIdx];
      let minDist = 9999;
      for (let i = 0; i < pts.length - 1; i++) {
        const d = distPointToSegment(x, y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
        if (d < minDist) minDist = d;
      }
      if (minDist < 90) {
        const factor = Math.exp(-(minDist * minDist) / 2304);
        elev = Math.max(4, elev * (1 - 0.5 * factor));
      }
    }

    return elev;
  };

  // Lightweight 34x24 grid (4.4x fewer cells than 72x50)
  const cols = 34;
  const rows = 24;
  const dx = 1000 / cols;
  const dy = 700 / rows;
  const grid: number[][] = [];

  let minE = Infinity;
  let maxE = -Infinity;
  for (let r = 0; r <= rows; r++) {
    const rowArr: number[] = [];
    for (let c = 0; c <= cols; c++) {
      const val = sampleElevation(c * dx, r * dy);
      rowArr.push(val);
      if (val < minE) minE = val;
      if (val > maxE) maxE = val;
    }
    grid.push(rowArr);
  }

  // Cap at 7 well-spaced contour levels across plains & mountains
  const candidateLevels = [25, 50, 80, 120, 180, 260, 380, 520, 700, 950];
  let levels = candidateLevels.filter((lv) => lv > minE + 5 && lv < maxE - 10);
  if (levels.length > 7) {
    const step = (levels.length - 1) / 6;
    levels = Array.from({ length: 7 }, (_, i) => levels[Math.round(i * step)]);
  } else if (levels.length < 4) {
    const step = Math.max(10, (maxE - minE) / 6);
    levels = Array.from({ length: 5 }, (_, k) => Math.round((minE + step * (k + 1)) / 5) * 5);
  }

  const contours: Array<{
    elevationM: number;
    isIndex: boolean;
    pathD: string;
    labelX: number;
    labelY: number;
  }> = [];

  const interp = (v1: number, v2: number, level: number) => {
    const denom = v2 - v1;
    if (Math.abs(denom) < 1e-6) return 0.5;
    return Math.max(0.05, Math.min(0.95, (level - v1) / denom));
  };

  levels.forEach((level, levelIdx) => {
    type EdgePt = { key: string; x: number; y: number };
    const segments: Array<[EdgePt, EdgePt]> = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const vTL = grid[r][c];
        const vTR = grid[r][c + 1];
        const vBR = grid[r + 1][c + 1];
        const vBL = grid[r + 1][c];

        const idx =
          (vTL >= level ? 8 : 0) |
          (vTR >= level ? 4 : 0) |
          (vBR >= level ? 2 : 0) |
          (vBL >= level ? 1 : 0);

        if (idx === 0 || idx === 15) continue;

        const top: EdgePt = {
          key: `H:${r}:${c}`,
          x: (c + interp(vTL, vTR, level)) * dx,
          y: r * dy,
        };
        const right: EdgePt = {
          key: `V:${r}:${c + 1}`,
          x: (c + 1) * dx,
          y: (r + interp(vTR, vBR, level)) * dy,
        };
        const bottom: EdgePt = {
          key: `H:${r + 1}:${c}`,
          x: (c + interp(vBL, vBR, level)) * dx,
          y: (r + 1) * dy,
        };
        const left: EdgePt = {
          key: `V:${r}:${c}`,
          x: c * dx,
          y: (r + interp(vTL, vBL, level)) * dy,
        };

        switch (idx) {
          case 1:
          case 14:
            segments.push([left, bottom]);
            break;
          case 2:
          case 13:
            segments.push([bottom, right]);
            break;
          case 3:
          case 12:
            segments.push([left, right]);
            break;
          case 4:
          case 11:
            segments.push([top, right]);
            break;
          case 5:
            segments.push([left, top]);
            segments.push([bottom, right]);
            break;
          case 6:
          case 9:
            segments.push([top, bottom]);
            break;
          case 7:
          case 8:
            segments.push([left, top]);
            break;
          case 10:
            segments.push([top, right]);
            segments.push([left, bottom]);
            break;
        }
      }
    }

    const adj = new Map<string, number[]>();
    segments.forEach(([a, b], sIdx) => {
      if (!adj.has(a.key)) adj.set(a.key, []);
      if (!adj.has(b.key)) adj.set(b.key, []);
      adj.get(a.key)!.push(sIdx);
      adj.get(b.key)!.push(sIdx);
    });

    const used = new Uint8Array(segments.length);
    const polylines: Array<Array<{ x: number; y: number }>> = [];

    for (let sIdx = 0; sIdx < segments.length; sIdx++) {
      if (used[sIdx]) continue;
      used[sIdx] = 1;
      const [startA, startB] = segments[sIdx];
      const chain: EdgePt[] = [startA, startB];

      while (true) {
        const tail = chain[chain.length - 1];
        const nextSeg = (adj.get(tail.key) ?? []).find((cand) => !used[cand]);
        if (nextSeg === undefined) break;
        used[nextSeg] = 1;
        const [p0, p1] = segments[nextSeg];
        chain.push(p0.key === tail.key ? p1 : p0);
      }

      while (true) {
        const head = chain[0];
        const prevSeg = (adj.get(head.key) ?? []).find((cand) => !used[cand]);
        if (prevSeg === undefined) break;
        used[prevSeg] = 1;
        const [p0, p1] = segments[prevSeg];
        chain.unshift(p0.key === head.key ? p1 : p0);
      }

      if (chain.length >= 4) {
        polylines.push(chain.map((pt) => ({ x: pt.x, y: pt.y })));
      }
    }

    if (polylines.length === 0) return;

    const pathParts: string[] = [];
    let longestPoly = polylines[0];

    for (const poly of polylines) {
      if (poly.length > longestPoly.length) longestPoly = poly;
      const s = rdpSimplify(poly, 4.5);
      if (s.length < 2) continue;

      let d = `M${Math.round(s[0].x)} ${Math.round(s[0].y)}`;
      if (s.length === 2) {
        d += `L${Math.round(s[1].x)} ${Math.round(s[1].y)}`;
      } else {
        for (let i = 1; i < s.length - 1; i++) {
          const mx = Math.round((s[i].x + s[i + 1].x) / 2);
          const my = Math.round((s[i].y + s[i + 1].y) / 2);
          d += `Q${Math.round(s[i].x)} ${Math.round(s[i].y)} ${mx} ${my}`;
        }
        const last = s[s.length - 1];
        d += `L${Math.round(last.x)} ${Math.round(last.y)}`;
      }
      pathParts.push(d);
    }

    if (pathParts.length > 0) {
      const labelPt = longestPoly[Math.floor(longestPoly.length * 0.5)];
      contours.push({
        elevationM: level,
        isIndex: levelIdx % 2 === 0,
        pathD: pathParts.join(' '),
        labelX: Math.round(clamp(labelPt.x, 60, 940)),
        labelY: Math.round(clamp(labelPt.y, 50, 650)),
      });
    }
  });

  return contours;
}

function generateHouseFootprints(
  area: { name: string; density: 'dense' | 'suburban' | 'rural'; x: number; y: number; radius: number },
  seedText: string
) {
  const rng = createSeededRng(`${seedText}-${area.name}-houses`);
  const count = area.density === 'dense' ? 40 : area.density === 'suburban' ? 26 : 12;
  const houses: Array<{ x: number; y: number; w: number; h: number; rot: number }> = [];
  const blockTilt = (rng() - 0.5) * 28;

  for (let i = 0; i < count; i++) {
    // Cluster houses loosely along mini street rows inside the area radius
    const ring = Math.sqrt(rng()) * (area.radius * 0.82);
    const angle = rng() * Math.PI * 2;
    const rawX = area.x + ring * Math.cos(angle);
    const rawY = area.y + ring * Math.sin(angle);

    // Slight grid snapping for urban/suburban blocks
    const snap = area.density === 'dense' ? 11 : area.density === 'suburban' ? 14 : 18;
    const gx = Math.round(rawX / snap) * snap + (rng() - 0.5) * 3;
    const gy = Math.round(rawY / snap) * snap + (rng() - 0.5) * 3;

    const w = area.density === 'dense' ? 6 + rng() * 5 : area.density === 'suburban' ? 5.5 + rng() * 3.5 : 5 + rng() * 3;
    const h = area.density === 'dense' ? 5 + rng() * 4 : area.density === 'suburban' ? 4.5 + rng() * 3 : 4 + rng() * 2.5;

    // Avoid overlapping too tightly with previously placed houses
    const tooClose = houses.some(
      (other) => Math.hypot(other.x - gx, other.y - gy) < (area.density === 'dense' ? 8.5 : 11)
    );
    if (tooClose) continue;

    houses.push({
      x: Math.round(clamp(gx, 45, 955) * 10) / 10,
      y: Math.round(clamp(gy, 45, 655) * 10) / 10,
      w: Math.round(w * 10) / 10,
      h: Math.round(h * 10) / 10,
      rot: Math.round((blockTilt + (rng() - 0.5) * 12) * 10) / 10,
    });
  }

  return houses;
}

function generateDefaultBoundaryPath(
  neighbors: Array<{ edgeX: number; edgeY: number }>,
  terrainType: string,
  seedText: string
): string {
  const rng = createSeededRng(`${seedText}-boundary`);
  const cx = 500;
  const cy = 350;
  // Keep boundary inside ~95..905 x 80..620 so neighboring municipalities' territory is clearly visible around all edges
  const rx = terrainType === 'island' ? 335 : 375;
  const ry = terrainType === 'coastal' ? 235 : 248;
  const numPts = 22;
  const pts: Array<{ x: number; y: number }> = [];

  for (let i = 0; i < numPts; i++) {
    const theta = (i / numPts) * Math.PI * 2;
    const wobble =
      1 +
      0.075 * Math.sin(theta * 3 + rng() * 2) +
      0.045 * Math.cos(theta * 5 + 0.8) +
      0.03 * Math.sin(theta * 7);
    let px = cx + rx * wobble * Math.cos(theta);
    let py = cy + ry * wobble * Math.sin(theta);

    neighbors.forEach((nb) => {
      const dist = Math.hypot(px - nb.edgeX, py - nb.edgeY);
      if (dist < 105) {
        px += (cx - px) * 0.1;
        py += (cy - py) * 0.1;
      }
    });

    pts.push({
      x: clamp(px, 92, 908),
      y: clamp(py, 78, 622),
    });
  }

  return buildOrganicClosedPath(pts);
}

const DIRECTION_OUTER_ANCHORS: Record<string, { x: number; y: number }> = {
  北: { x: 500, y: 42 },
  北東: { x: 890, y: 66 },
  東: { x: 944, y: 350 },
  南東: { x: 890, y: 634 },
  南: { x: 500, y: 658 },
  南西: { x: 110, y: 634 },
  西: { x: 56, y: 350 },
  北西: { x: 110, y: 66 },
};

const REGION_FLAVOR_PROMPTS: Record<string, string> = {
  auto: '名前の響き・漢字の印象から最も自然で魅力的な日本の地理・風土・自治体規模を自動解釈して設定してください。',
  coastal: '海に面した港町・漁業・海洋文化・海辺の景勝地や臨海鉄道を特色とする沿岸自治体として設定してください。',
  mountain: '緑豊かな山間地・渓谷・高原・温泉・林業や登山鉄道などを特色とする山岳・高原自治体として設定してください。',
  academic: '大学や研究機関が集積し、緑の計画都市と学術文化・先端産業が調和した学園・研究都市として設定してください。',
  historic: '城下町・宿場町・寺社や伝統工芸・蔵造りの街並みが残り、歴史ある街道と鉄道が交わる歴史文化自治体として設定してください。',
  futuristic: '新駅・高速交通・再開発拠点と水辺の環境デザイン・スマートインフラが融合した次世代型の先進自治体として設定してください。',
};

const POPULATION_SCALE_PROMPTS: Record<string, string> = {
  auto: '自治体の規模（市・町・村）と名前の印象に合わせて自然な人口規模を設定してください。なお「市」であっても、かつての基幹産業衰退や過疎化・合併特例等により現在人口が市制施行ライン（50,000人）を下回っているケース（例：12,000〜45,000人）も、名前や設定に合致する場合は積極的に採用して構いません。',
  under_city_threshold:
    '【重要指定】自治体は必ず「市」としつつ、現在の推計人口は日本の地方自治法における市制施行ライン（50,000人）を下回る規模（12,000〜44,000人程度）に設定してください。かつて昭和期に林業・鉱業・港湾・鉄道要衝などで人口5万人を超えて市制施行した後に減少した経緯、または平成の大合併の人口3万人特例で市制に移行した経緯などを、1960年〜2035年の人口推移データ・歴史年表・legalStatusNote に整合性をもって織り込んでください。',
  compact:
    '人口3,000〜28,000人程度のコンパクトな規模の自治体として設定してください（もし「市」の場合は5万人未満の市としての歴史的経緯を明記）。',
  large:
    '人口120,000〜450,000人程度の都市基盤が発達した中核的・広域拠点都市として設定してください。',
};

const MUNICIPALITY_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    identity: {
      type: Type.OBJECT,
      properties: {
        fullName: { type: Type.STRING, description: '市町村の正式名称（例：蒼川市、霧ヶ峰町、星見野村）' },
        baseName: { type: Type.STRING, description: '入力された元の名前' },
        reading: { type: Type.STRING, description: 'ひらがなの読み（例：あおかわし）' },
        romaji: { type: Type.STRING, description: '英語・ローマ字表記（例：Aokawa City）' },
        type: { type: Type.STRING, description: '市、町、村 のいずれか1文字' },
        prefecture: { type: Type.STRING, description: '架空または地域性を示す都道府県名（例：信越県、東山県など）' },
        region: { type: Type.STRING, description: '地方区分と地理的概況（例：中部地方・日本海側）' },
        catchphrase: { type: Type.STRING, description: '自治体公式キャッチフレーズ' },
        establishedDate: { type: Type.STRING, description: '施行年月日（例：1954年（昭和29年）10月1日）' },
        municipalityCode: { type: Type.STRING, description: '6桁の架空全国地方公共団体コード風番号（例：20418-7）' },
        hallAddress: { type: Type.STRING, description: '市役所または町村役場の架空所在地' },
        mayorName: { type: Type.STRING, description: '架空の首長名（例：高橋 誠一）' },
      },
      required: [
        'fullName', 'baseName', 'reading', 'romaji', 'type', 'prefecture',
        'region', 'catchphrase', 'establishedDate', 'municipalityCode', 'hallAddress', 'mayorName'
      ],
    },
    emblem: {
      type: Type.OBJECT,
      properties: {
        concept: { type: Type.STRING, description: '市町村章のデザイン意図・由来（120〜180文字）' },
        primaryColor: { type: Type.STRING, description: '日本の伝統色に基づく16進カラーコード（例：#1E3A8A）' },
        secondaryColor: { type: Type.STRING, description: 'アクセント用の16進カラーコード（例：#B45309）' },
        svgPaths: {
          type: Type.ARRAY,
          description: '200x200のSVG座標系(中心100,100)に描く対称的・幾何学的な日本の自治体章を構成する3〜6個のSVGパス',
          items: {
            type: Type.OBJECT,
            properties: {
              d: { type: Type.STRING, description: '有効なSVG pathのd属性（座標は20〜180の範囲内）' },
              role: { type: Type.STRING, description: 'primary | secondary | cutout のいずれか' },
              fill: { type: Type.BOOLEAN, description: 'trueなら塗りつぶし、falseなら輪郭線' },
              strokeWidth: { type: Type.NUMBER, description: 'fillがfalseのときの線幅（8〜20程度）' },
            },
            required: ['d', 'role', 'fill'],
          },
        },
      },
      required: ['concept', 'primaryColor', 'secondaryColor', 'svgPaths'],
    },
    demographics: {
      type: Type.OBJECT,
      properties: {
        population: { type: Type.INTEGER, description: '現在の推計人口（人）' },
        households: { type: Type.INTEGER, description: '世帯数' },
        areaKm2: { type: Type.NUMBER, description: '面積（平方キロメートル）' },
        densityPerKm2: { type: Type.NUMBER, description: '人口密度（人/km2）' },
        agingRatePercent: { type: Type.NUMBER, description: '老年人口(65歳以上)割合 %' },
        youthRatePercent: { type: Type.NUMBER, description: '年少人口(0〜14歳)割合 %' },
        workingRatePercent: { type: Type.NUMBER, description: '生産年齢人口(15〜64歳)割合 %' },
        legalStatusNote: {
          type: Type.STRING,
          description: '地方自治法上の市制施行ライン（原則人口5万人）と現在の人口・自治体種別との関係や経緯の説明（80〜150文字）',
        },
        populationSummary: { type: Type.STRING, description: '人口構成および人口推移の解説（120〜180文字）' },
        populationHistory: {
          type: Type.ARRAY,
          description: '1960, 1970, 1980, 1990, 2000, 2010, 2020, 2025, 2035(推計)の9時点の人口推移',
          items: {
            type: Type.OBJECT,
            properties: {
              year: { type: Type.INTEGER },
              eraLabel: { type: Type.STRING, description: '和暦や推計ラベル（例：昭和35年、令和7年、推計）' },
              population: { type: Type.INTEGER },
              event: { type: Type.STRING, description: '人口増減の要因となった出来事（鉄道開通、団地造成、合併、市制施行など簡潔に）' },
            },
            required: ['year', 'eraLabel', 'population'],
          },
        },
      },
      required: [
        'population', 'households', 'areaKm2', 'densityPerKm2',
        'agingRatePercent', 'youthRatePercent', 'workingRatePercent',
        'legalStatusNote', 'populationSummary', 'populationHistory'
      ],
    },
    symbols: {
      type: Type.OBJECT,
      properties: {
        tree: { type: Type.STRING, description: '自治体の木と選定理由' },
        flower: { type: Type.STRING, description: '自治体の花と選定理由' },
        bird: { type: Type.STRING, description: '自治体の鳥と選定理由' },
        mascot: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            description: { type: Type.STRING },
          },
          required: ['name', 'description'],
        },
      },
      required: ['tree', 'flower', 'bird', 'mascot'],
    },
    characteristics: {
      type: Type.OBJECT,
      properties: {
        overview: { type: Type.STRING, description: 'まちの特色・都市像の詳細解説（220〜320文字）' },
        geographyClimate: { type: Type.STRING, description: '地形と気候の特徴（120〜180文字）' },
        climateMetrics: {
          type: Type.OBJECT,
          properties: {
            avgTempC: { type: Type.NUMBER, description: '年平均気温（℃）' },
            annualRainfallMm: { type: Type.INTEGER, description: '年間降水量（mm）' },
            climateType: { type: Type.STRING, description: '気候区分（例：日本海側気候、内陸性気候など）' },
          },
          required: ['avgTempC', 'annualRainfallMm', 'climateType'],
        },
        industries: {
          type: Type.ARRAY,
          description: '主要産業3〜4項目（sharePercentの合計が100になるように）',
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              sharePercent: { type: Type.NUMBER },
              description: { type: Type.STRING },
            },
            required: ['name', 'sharePercent', 'description'],
          },
        },
        specialties: {
          type: Type.ARRAY,
          description: '名産品・特産品3〜4点',
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              category: { type: Type.STRING, description: '農産物、水産物、伝統工芸、銘菓・醸造など' },
              description: { type: Type.STRING },
            },
            required: ['name', 'category', 'description'],
          },
        },
      },
      required: ['overview', 'geographyClimate', 'climateMetrics', 'industries', 'specialties'],
    },
    mapData: {
      type: Type.OBJECT,
      description: '幅1000×高さ700の地図座標系データ',
      properties: {
        terrainType: { type: Type.STRING, description: 'coastal | mountain | basin | river_plain | island | plateau' },
        compassNote: { type: Type.STRING, description: '方角と地形の概況（例：北西に連山を仰ぎ、南に湾が開ける）' },
        waterBodies: {
          type: Type.ARRAY,
          description: '海・湖・河川（sea/lakeは閉じたSVGパス、riverはMとC/Q/Lからなる流路パス）',
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              kind: { type: Type.STRING, description: 'sea | lake | river' },
              pathD: { type: Type.STRING, description: '1000x700座標系での有効なSVG path d属性' },
              labelX: { type: Type.NUMBER },
              labelY: { type: Type.NUMBER },
            },
            required: ['name', 'kind', 'pathD', 'labelX', 'labelY'],
          },
        },
        mountains: {
          type: Type.ARRAY,
          description: '2〜4座の主な山岳（x: 90..910, y: 80..620）',
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              elevationM: { type: Type.INTEGER },
              x: { type: Type.NUMBER },
              y: { type: Type.NUMBER },
              radius: { type: Type.NUMBER, description: '45〜90の範囲' },
            },
            required: ['name', 'elevationM', 'x', 'y', 'radius'],
          },
        },
        districts: {
          type: Type.ARRAY,
          description: '4〜6個の主要地区・エリア',
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              reading: { type: Type.STRING },
              x: { type: Type.NUMBER },
              y: { type: Type.NUMBER },
              radius: { type: Type.NUMBER, description: '55〜95の範囲' },
              kind: { type: Type.STRING, description: 'downtown | residential | industrial | rural | port | resort' },
              description: { type: Type.STRING },
            },
            required: ['name', 'reading', 'x', 'y', 'radius', 'kind', 'description'],
          },
        },
        residentialAreas: {
          type: Type.ARRAY,
          description: '住宅が集積する4〜6箇所の住宅地・集落エリア（駅周辺や郊外団地・在来集落など、水面や山頂と重ならない位置に配置）',
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING, description: '例：本町住宅街、みどりヶ丘団地、川辺集落' },
              density: { type: Type.STRING, description: 'dense | suburban | rural のいずれか' },
              x: { type: Type.NUMBER, description: '110〜890' },
              y: { type: Type.NUMBER, description: '100〜600' },
              radius: { type: Type.NUMBER, description: '40〜75' },
              housingType: { type: Type.STRING, description: '例：駅近中高層住宅・町家、郊外戸建ニュータウン、農村型古民家集落' },
              description: { type: Type.STRING },
            },
            required: ['name', 'density', 'x', 'y', 'radius', 'housingType', 'description'],
          },
        },
        roads: {
          type: Type.ARRAY,
          description: '2〜4本の主要道路（高速道路・国道・県道）。隣町へ向けて地図端（x=20/980, y=20/680付近）まで延びるSVGパス',
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              kind: { type: Type.STRING, description: 'expressway | national | prefectural' },
              pathD: { type: Type.STRING },
            },
            required: ['name', 'kind', 'pathD'],
          },
        },
        neighbors: {
          type: Type.ARRAY,
          description: '地図の外縁（北・東・南・西など）で接する3〜5個の隣接自治体と道路・鉄道の接続情報',
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING, description: '隣町の名称（例：白峰町、港南市）' },
              direction: { type: Type.STRING, description: '北 | 北東 | 東 | 南東 | 南 | 南西 | 西 | 北西 のいずれか' },
              edgeX: { type: Type.NUMBER, description: '地図境界付近の接続X座標（例：左端なら45、右端なら955、上下端なら200〜800）' },
              edgeY: { type: Type.NUMBER, description: '地図境界付近の接続Y座標（例：上端なら36、下端なら664、左右端なら150〜550）' },
              connectionType: { type: Type.STRING, description: '接続する路線・道路名（例：JR蒼川本線・国道18号）' },
              relationNote: { type: Type.STRING, description: '通勤・通学、観光連携、峠道・橋梁などのつながりの説明' },
            },
            required: ['name', 'direction', 'edgeX', 'edgeY', 'connectionType', 'relationNote'],
          },
        },
      },
      required: ['terrainType', 'compassNote', 'waterBodies', 'mountains', 'districts', 'residentialAreas', 'roads', 'neighbors'],
    },
    railways: {
      type: Type.OBJECT,
      properties: {
        overview: { type: Type.STRING, description: '鉄道交通網の特色（100〜160文字）' },
        lines: {
          type: Type.ARRAY,
          description: '2〜3路線の鉄道データ（各路線4〜6駅、始発から終点へ地図上で滑らかに並ぶ座標。隣町方面へ接続する幹線を含む）',
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              name: { type: Type.STRING },
              operator: { type: Type.STRING },
              color: { type: Type.STRING, description: '視認性の高い路線カラー16進コード' },
              lineCode: { type: Type.STRING, description: '英字2文字の路線記号（例：AK）' },
              description: { type: Type.STRING },
              dailyRidership: { type: Type.STRING, description: '例：約28,400人/日' },
              stations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING, description: '駅名（「駅」は付けない、例：蒼川中央）' },
                    reading: { type: Type.STRING },
                    stationNumber: { type: Type.STRING, description: '例：AK-01' },
                    x: { type: Type.NUMBER, description: '地図上のX座標（80〜920）' },
                    y: { type: Type.NUMBER, description: '地図上のY座標（80〜620）' },
                    isMajor: { type: Type.BOOLEAN },
                    transfers: { type: Type.ARRAY, items: { type: Type.STRING } },
                    dailyPassengers: { type: Type.INTEGER },
                    description: { type: Type.STRING },
                  },
                  required: ['name', 'reading', 'stationNumber', 'x', 'y', 'isMajor', 'transfers', 'dailyPassengers', 'description'],
                },
              },
            },
            required: ['id', 'name', 'operator', 'color', 'lineCode', 'description', 'dailyRidership', 'stations'],
          },
        },
      },
      required: ['overview', 'lines'],
    },
    history: {
      type: Type.OBJECT,
      properties: {
        etymology: { type: Type.STRING, description: '地名・市町村名の由来（120〜180文字）' },
        timeline: {
          type: Type.ARRAY,
          description: '古代/中世〜江戸〜明治〜昭和〜平成〜令和の6〜8項目の歴史年表',
          items: {
            type: Type.OBJECT,
            properties: {
              year: { type: Type.STRING, description: '例：1889年、1964年、2005年' },
              era: { type: Type.STRING, description: '例：明治22年、昭和39年' },
              title: { type: Type.STRING },
              description: { type: Type.STRING },
            },
            required: ['year', 'era', 'title', 'description'],
          },
        },
      },
      required: ['etymology', 'timeline'],
    },
    tourism: {
      type: Type.OBJECT,
      properties: {
        overview: { type: Type.STRING, description: '観光の魅力総論（100〜150文字）' },
        spots: {
          type: Type.ARRAY,
          description: '4〜5箇所の観光名所（地図上の陸地座標と一致させる）',
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              name: { type: Type.STRING },
              reading: { type: Type.STRING },
              category: { type: Type.STRING },
              bestSeason: { type: Type.STRING },
              access: { type: Type.STRING },
              x: { type: Type.NUMBER, description: '地図上のX座標（80〜920）' },
              y: { type: Type.NUMBER, description: '地図上のY座標（80〜620）' },
              description: { type: Type.STRING },
              highlight: { type: Type.STRING },
            },
            required: ['id', 'name', 'reading', 'category', 'bestSeason', 'access', 'x', 'y', 'description', 'highlight'],
          },
        },
      },
      required: ['overview', 'spots'],
    },
  },
  required: [
    'identity', 'emblem', 'demographics', 'symbols',
    'characteristics', 'mapData', 'railways', 'history', 'tourism'
  ],
  propertyOrdering: [
    'identity', 'emblem', 'demographics', 'symbols',
    'characteristics', 'mapData', 'railways', 'history', 'tourism'
  ],
};

function buildFallbackEmblemPaths(seedText: string) {
  const hash = Array.from(seedText).reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const variant = hash % 3;
  if (variant === 0) {
    return [
      { d: 'M100 22 A78 78 0 1 1 99.9 22 Z', role: 'primary', fill: false, strokeWidth: 14 },
      { d: 'M100 42 L148 134 L100 112 L52 134 Z', role: 'secondary', fill: true },
      { d: 'M100 72 A14 14 0 1 1 99.9 72 Z', role: 'cutout', fill: true },
    ];
  }
  if (variant === 1) {
    return [
      { d: 'M100 24 A76 76 0 1 1 99.9 24 Z', role: 'primary', fill: true },
      { d: 'M100 46 A54 54 0 1 1 99.9 46 Z', role: 'cutout', fill: true },
      { d: 'M52 118 Q100 66 148 118 Q100 100 52 118 Z', role: 'secondary', fill: true },
      { d: 'M100 32 L100 168', role: 'primary', fill: false, strokeWidth: 10 },
    ];
  }
  return [
    { d: 'M100 26 L166 100 L100 174 L34 100 Z', role: 'primary', fill: false, strokeWidth: 14 },
    { d: 'M100 54 A46 46 0 1 1 99.9 54 Z', role: 'secondary', fill: true },
    { d: 'M100 74 A26 26 0 1 1 99.9 74 Z', role: 'cutout', fill: true },
  ];
}

function buildLegalStatusNote(
  typeChar: '市' | '町' | '村',
  population: number,
  peakPopulation: number,
  peakYear: number,
  aiNote: string
): string {
  const CITY_THRESHOLD = 50000;
  if (aiNote && aiNote.trim().length >= 25) {
    return aiNote.trim();
  }
  if (typeChar === '市' && population < CITY_THRESHOLD) {
    if (peakPopulation >= CITY_THRESHOLD) {
      return `地方自治法第8条の原則的な市制施行要件（人口5万人）を現在は下回っていますが、${peakYear}年頃にピーク人口（約${peakPopulation.toLocaleString('ja-JP')}人）を記録した時期に市制を敷いた歴史的経緯により、現在も「市」の地位を維持しています。`;
    }
    return `現在人口は地方自治法第8条の原則ライン（5万人）を下回っていますが、昭和期の市町村合併や平成の合併特例法（人口3万人要件の特例等）を適用して市制を施行・維持している「5万人未満の市」です。`;
  }
  if (typeChar !== '市' && population >= CITY_THRESHOLD) {
    return `現在人口は市制施行の目安である5万人を上回っていますが、住民合意や周辺自治体との調整・財政方針等により、単独で「${typeChar}」の自治形態を維持しています。`;
  }
  if (typeChar === '市') {
    return `現在人口は${population.toLocaleString('ja-JP')}人であり、地方自治法第8条が定める市制施行の人口要件（5万人以上）を満たす都市規模を有しています。`;
  }
  return `現在人口は${population.toLocaleString('ja-JP')}人であり、${typeChar}としての標準的な行政・生活圏規模に適合しています。`;
}

function sanitizeAndNormalizeProfile(
  raw: any,
  inputName: string,
  requestedType: string,
  populationScale: string
) {
  const baseName = inputName.trim();
  const typeChar: '市' | '町' | '村' =
    raw?.identity?.type === '市' || raw?.identity?.type === '町' || raw?.identity?.type === '村'
      ? raw.identity.type
      : requestedType === '市' || requestedType === '町' || requestedType === '村'
        ? (requestedType as '市' | '町' | '村')
        : '市';

  let fullName = typeof raw?.identity?.fullName === 'string' && raw.identity.fullName.trim()
    ? raw.identity.fullName.trim()
    : `${baseName}${typeChar}`;
  if (!/[市町村]$/.test(fullName)) {
    fullName = `${fullName}${typeChar}`;
  }

  let population = Math.max(400, Math.round(Number(raw?.demographics?.population) || 48500));

  const historyPoints = (Array.isArray(raw?.demographics?.populationHistory)
    ? raw.demographics.populationHistory
    : []
  )
    .map((p: any) => ({
      year: Math.round(Number(p?.year) || 2000),
      eraLabel: String(p?.eraLabel || ''),
      population: Math.max(100, Math.round(Number(p?.population) || population)),
      event: p?.event ? String(p.event) : undefined,
    }))
    .sort((a: any, b: any) => a.year - b.year);

  // Enforce consistency if user explicitly requested under-threshold city
  if (populationScale === 'under_city_threshold' && typeChar === '市' && population >= 50000) {
    const scaleFactor = 36500 / population;
    population = Math.round(population * scaleFactor);
    historyPoints.forEach((pt: any) => {
      if (pt.year >= 2015) {
        pt.population = Math.min(47500, Math.round(pt.population * scaleFactor));
      }
    });
  }

  const peakPoint = historyPoints.reduce(
    (best: { year: number; population: number }, cur: any) =>
      cur.population > best.population ? { year: cur.year, population: cur.population } : best,
    { year: 2025, population }
  );

  const CITY_THRESHOLD = 50000;
  const meetsCityThreshold = population >= CITY_THRESHOLD;
  const legalStatusNote = buildLegalStatusNote(
    typeChar,
    population,
    peakPoint.population,
    peakPoint.year,
    String(raw?.demographics?.legalStatusNote || '')
  );

  const areaKm2 = Math.max(4.5, Math.round((Number(raw?.demographics?.areaKm2) || 128.4) * 100) / 100);
  const densityPerKm2 = Math.round((population / areaKm2) * 10) / 10;
  const households = Math.max(180, Math.round(Number(raw?.demographics?.households) || population / 2.3));

  const youthRaw = clamp(Number(raw?.demographics?.youthRatePercent) || 11.8, 5, 25);
  const agingRaw = clamp(Number(raw?.demographics?.agingRatePercent) || 29.4, 12, 58);
  const workingRatePercent = Math.round((100 - youthRaw - agingRaw) * 10) / 10;

  const rawPaths = Array.isArray(raw?.emblem?.svgPaths) ? raw.emblem.svgPaths : [];
  const validPaths = rawPaths
    .map((p: any) => {
      const d = sanitizeSvgPath(p?.d);
      if (!d) return null;
      const role = p?.role === 'secondary' || p?.role === 'cutout' ? p.role : 'primary';
      return {
        d,
        role,
        fill: Boolean(p?.fill ?? true),
        strokeWidth: clamp(Number(p?.strokeWidth) || 12, 3, 28),
      };
    })
    .filter(Boolean);

  const svgPaths = validPaths.length >= 2 ? validPaths : buildFallbackEmblemPaths(fullName);

  const terrainType = (['coastal', 'mountain', 'basin', 'river_plain', 'island', 'plateau'].includes(
    raw?.mapData?.terrainType
  )
    ? raw.mapData.terrainType
    : 'river_plain') as 'coastal' | 'mountain' | 'basin' | 'river_plain' | 'island' | 'plateau';

  const waterBodies = (Array.isArray(raw?.mapData?.waterBodies) ? raw.mapData.waterBodies : [])
    .map((w: any) => {
      const pathD = sanitizeSvgPath(w?.pathD);
      if (!pathD) return null;
      const kind = w?.kind === 'sea' || w?.kind === 'lake' ? w.kind : 'river';
      return {
        name: String(w?.name || '清流'),
        kind,
        pathD,
        labelX: clamp(Number(w?.labelX) || 500, 60, 940),
        labelY: clamp(Number(w?.labelY) || 350, 50, 650),
      };
    })
    .filter(Boolean);

  const roads = (Array.isArray(raw?.mapData?.roads) ? raw.mapData.roads : [])
    .map((r: any) => {
      const pathD = sanitizeSvgPath(r?.pathD);
      if (!pathD) return null;
      const kind =
        r?.kind === 'expressway' || r?.kind === 'prefectural' ? r.kind : 'national';
      return {
        name: String(r?.name || '主要国道'),
        kind,
        pathD,
      };
    })
    .filter(Boolean);

  const mountains = (Array.isArray(raw?.mapData?.mountains) ? raw.mapData.mountains : []).map((m: any) => ({
    name: String(m?.name || '高嶺山'),
    elevationM: Math.max(120, Math.round(Number(m?.elevationM) || 840)),
    x: clamp(Number(m?.x) || 200, 80, 920),
    y: clamp(Number(m?.y) || 140, 80, 620),
    radius: clamp(Number(m?.radius) || 65, 38, 105),
  }));

  const districts = (Array.isArray(raw?.mapData?.districts) ? raw.mapData.districts : []).map((d: any) => ({
    name: String(d?.name || '中央地区'),
    reading: String(d?.reading || 'ちゅうおうちく'),
    x: clamp(Number(d?.x) || 500, 90, 910),
    y: clamp(Number(d?.y) || 350, 90, 610),
    radius: clamp(Number(d?.radius) || 70, 45, 115),
    kind: (['downtown', 'residential', 'industrial', 'rural', 'port', 'resort'].includes(d?.kind)
      ? d.kind
      : 'residential') as 'downtown' | 'residential' | 'industrial' | 'rural' | 'port' | 'resort',
    description: String(d?.description || ''),
  }));

  // Normalize residential areas (fallback from districts if Gemini omits)
  const rawResAreas = Array.isArray(raw?.mapData?.residentialAreas) && raw.mapData.residentialAreas.length > 0
    ? raw.mapData.residentialAreas
    : districts
        .filter((d: any) => d.kind === 'downtown' || d.kind === 'residential' || d.kind === 'rural' || d.kind === 'port')
        .slice(0, 4)
        .map((d: any) => ({
          name: `${d.name}住宅街`,
          density: d.kind === 'downtown' ? 'dense' : d.kind === 'rural' ? 'rural' : 'suburban',
          x: d.x,
          y: d.y,
          radius: Math.min(72, Math.max(44, d.radius * 0.85)),
          housingType: d.kind === 'downtown' ? '駅前市街地・中高層集合住宅' : d.kind === 'rural' ? '散居・農村型戸建集落' : '戸建中心の住宅団地',
          description: d.description || `${d.name}周辺に広がる居住エリア。`,
        }));

  const residentialAreas = rawResAreas.map((ra: any) => {
    const density: 'dense' | 'suburban' | 'rural' =
      ra?.density === 'dense' || ra?.density === 'rural' ? ra.density : 'suburban';
    const areaObj = {
      name: String(ra?.name || '中央住宅区'),
      density,
      x: clamp(Number(ra?.x) || 480, 90, 910),
      y: clamp(Number(ra?.y) || 340, 90, 610),
      radius: clamp(Number(ra?.radius) || 58, 38, 82),
      housingType: String(ra?.housingType || '一般住宅街'),
      description: String(ra?.description || ''),
    };
    return {
      ...areaObj,
      houses: generateHouseFootprints(areaObj, fullName),
    };
  });

  const validDirections = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'] as const;
  const neighbors = (Array.isArray(raw?.mapData?.neighbors) && raw.mapData.neighbors.length > 0
    ? raw.mapData.neighbors
    : [
        {
          name: '白峰町',
          direction: '北',
          edgeX: 500,
          edgeY: 36,
          connectionType: '県道・山岳峠ルート',
          relationNote: '峠を越えて林業・観光で往来がある隣接町。',
        },
        {
          name: '東野市',
          direction: '東',
          edgeX: 956,
          edgeY: 340,
          connectionType: '幹線鉄道・国道',
          relationNote: '通勤・通学や商業で結びつきの強い隣接都市。',
        },
        {
          name: '西原村',
          direction: '西',
          edgeX: 44,
          edgeY: 360,
          connectionType: '幹線鉄道・河川沿い道路',
          relationNote: '河川流域を共有し農産物や生活交通で接続。',
        },
      ]
  ).map((nb: any) => {
    const dir = (validDirections.includes(nb?.direction) ? nb.direction : '東') as
      | '北'
      | '北東'
      | '東'
      | '南東'
      | '南'
      | '南西'
      | '西'
      | '北西';
    const anchor = DIRECTION_OUTER_ANCHORS[dir] ?? { x: 944, y: 350 };
    const rawX = Number(nb?.edgeX);
    const rawY = Number(nb?.edgeY);
    // Ensure neighbor badge sits cleanly in the outer adjacent territory ring outside the municipal boundary
    const inInnerBox =
      Number.isFinite(rawX) &&
      Number.isFinite(rawY) &&
      rawX > 115 &&
      rawX < 885 &&
      rawY > 95 &&
      rawY < 605;
    return {
      name: String(nb?.name || '隣接町'),
      direction: dir,
      edgeX: inInnerBox ? anchor.x : clamp(Number.isFinite(rawX) ? rawX : anchor.x, 42, 958),
      edgeY: inInnerBox ? anchor.y : clamp(Number.isFinite(rawY) ? rawY : anchor.y, 34, 666),
      connectionType: String(nb?.connectionType || '主要道路接続'),
      relationNote: String(nb?.relationNote || ''),
    };
  });

  const contourLines = generateContourLines(mountains, waterBodies, terrainType, fullName);
  const boundaryPathD = generateDefaultBoundaryPath(neighbors, terrainType, fullName);

  const lines = (Array.isArray(raw?.railways?.lines) ? raw.railways.lines : []).map((line: any, idx: number) => ({
    id: String(line?.id || `line-${idx + 1}`),
    name: String(line?.name || `${baseName}線`),
    operator: String(line?.operator || '地域鉄道'),
    color: normalizeHexColor(line?.color, idx === 0 ? '#1D4ED8' : idx === 1 ? '#0F766E' : '#B45309'),
    lineCode: String(line?.lineCode || 'RL').slice(0, 3).toUpperCase(),
    description: String(line?.description || ''),
    dailyRidership: String(line?.dailyRidership || '約12,000人/日'),
    stations: (Array.isArray(line?.stations) ? line.stations : []).map((st: any, sIdx: number) => ({
      name: String(st?.name || `第${sIdx + 1}`).replace(/駅$/, ''),
      reading: String(st?.reading || ''),
      stationNumber: String(st?.stationNumber || `${String(line?.lineCode || 'RL').slice(0, 2)}-0${sIdx + 1}`),
      x: clamp(Number(st?.x) || (160 + sIdx * 150), 70, 930),
      y: clamp(Number(st?.y) || (220 + idx * 140), 70, 630),
      isMajor: Boolean(st?.isMajor),
      transfers: Array.isArray(st?.transfers) ? st.transfers.map(String) : [],
      dailyPassengers: Math.max(50, Math.round(Number(st?.dailyPassengers) || 1200)),
      description: String(st?.description || ''),
    })),
  }));

  const spots = (Array.isArray(raw?.tourism?.spots) ? raw.tourism.spots : []).map((sp: any, idx: number) => ({
    id: String(sp?.id || `spot-${idx + 1}`),
    name: String(sp?.name || '名勝公園'),
    reading: String(sp?.reading || ''),
    category: String(sp?.category || '景勝地'),
    bestSeason: String(sp?.bestSeason || '通年'),
    access: String(sp?.access || '中心駅からバス15分'),
    x: clamp(Number(sp?.x) || (200 + idx * 140), 80, 920),
    y: clamp(Number(sp?.y) || 260, 80, 620),
    description: String(sp?.description || ''),
    highlight: String(sp?.highlight || ''),
  }));

  return {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    identity: {
      fullName,
      baseName,
      reading: String(raw?.identity?.reading || ''),
      romaji: String(raw?.identity?.romaji || `${baseName}`),
      type: typeChar,
      prefecture: String(raw?.identity?.prefecture || '東山県'),
      region: String(raw?.identity?.region || '本州中部'),
      catchphrase: String(raw?.identity?.catchphrase || '人と自然が響きあうまち'),
      establishedDate: String(raw?.identity?.establishedDate || '1955年（昭和30年）4月1日'),
      municipalityCode: String(raw?.identity?.municipalityCode || '20418-7'),
      hallAddress: String(raw?.identity?.hallAddress || `${fullName}中央一丁目1番地`),
      mayorName: String(raw?.identity?.mayorName || '佐藤 健太郎'),
    },
    emblem: {
      concept: String(raw?.emblem?.concept || ''),
      primaryColor: normalizeHexColor(raw?.emblem?.primaryColor, '#1E3A8A'),
      secondaryColor: normalizeHexColor(raw?.emblem?.secondaryColor, '#B45309'),
      svgPaths,
    },
    demographics: {
      population,
      households,
      areaKm2,
      densityPerKm2,
      agingRatePercent: Math.round(agingRaw * 10) / 10,
      youthRatePercent: Math.round(youthRaw * 10) / 10,
      workingRatePercent,
      cityThreshold: CITY_THRESHOLD,
      meetsCityThreshold,
      peakPopulation: peakPoint.population,
      peakYear: peakPoint.year,
      legalStatusNote,
      populationHistory: historyPoints,
      populationSummary: String(raw?.demographics?.populationSummary || ''),
    },
    symbols: {
      tree: String(raw?.symbols?.tree || 'ケヤキ'),
      flower: String(raw?.symbols?.flower || 'サクラ'),
      bird: String(raw?.symbols?.bird || 'カワセミ'),
      mascot: {
        name: String(raw?.symbols?.mascot?.name || `${baseName}ちゃん`),
        description: String(raw?.symbols?.mascot?.description || ''),
      },
    },
    characteristics: {
      overview: String(raw?.characteristics?.overview || ''),
      geographyClimate: String(raw?.characteristics?.geographyClimate || ''),
      climateMetrics: {
        avgTempC: Number(raw?.characteristics?.climateMetrics?.avgTempC) || 13.8,
        annualRainfallMm: Math.round(Number(raw?.characteristics?.climateMetrics?.annualRainfallMm) || 1420),
        climateType: String(raw?.characteristics?.climateMetrics?.climateType || '温帯湿潤気候'),
      },
      industries: Array.isArray(raw?.characteristics?.industries) ? raw.characteristics.industries : [],
      specialties: Array.isArray(raw?.characteristics?.specialties) ? raw.characteristics.specialties : [],
    },
    mapData: {
      terrainType,
      compassNote: String(raw?.mapData?.compassNote || ''),
      boundaryPathD,
      waterBodies,
      mountains,
      contourLines,
      districts,
      residentialAreas,
      roads,
      neighbors,
    },
    railways: {
      overview: String(raw?.railways?.overview || ''),
      lines,
    },
    history: {
      etymology: String(raw?.history?.etymology || ''),
      timeline: Array.isArray(raw?.history?.timeline) ? raw.history.timeline : [],
    },
    tourism: {
      overview: String(raw?.tourism?.overview || ''),
      spots,
    },
  };
}

const rateLimitState = {
  consecutive429Count: 0,
  last429AtMs: 0,
  blockedUntilMs: 0,
  h4BlockedUntilMs: 0,
};

function resetRateLimitState(usedModel?: string) {
  rateLimitState.consecutive429Count = 0;
  rateLimitState.last429AtMs = 0;
  rateLimitState.blockedUntilMs = 0;
  if (usedModel === 'gemini-4-hydrogen') {
    rateLimitState.h4BlockedUntilMs = 0;
  }
}

function safeSerializeError(err: any): string {
  const parts: string[] = [];
  if (err?.message) parts.push(String(err.message));
  if (err?.details) parts.push(JSON.stringify(err.details));
  if (err?.errorDetails) parts.push(JSON.stringify(err.errorDetails));
  if (err?.cause) parts.push(String(err.cause?.message || err.cause));
  try {
    parts.push(JSON.stringify(err));
  } catch {
    // Ignore circular references
  }
  return parts.join(' ');
}

function parseRetryAfterHeader(err: any): number | null {
  const rawHeaders = err?.headers || err?.response?.headers;
  if (!rawHeaders) return null;
  let val: string | null = null;
  if (typeof rawHeaders.get === 'function') {
    val = rawHeaders.get('retry-after');
  } else if (typeof rawHeaders === 'object') {
    val = rawHeaders['retry-after'] ?? rawHeaders['Retry-After'] ?? null;
  }
  if (!val) return null;
  const num = Number(val);
  if (Number.isFinite(num) && num > 0) {
    return Math.ceil(num);
  }
  const dateMs = Date.parse(val);
  if (Number.isFinite(dateMs)) {
    const diffSec = Math.ceil((dateMs - Date.now()) / 1000);
    if (diffSec > 0) return diffSec;
  }
  return null;
}

function extractDurationSecondsFromText(text: string): number | null {
  // e.g. "2m30s", "1m15.5s"
  const minSecMatch = text.match(/([0-9]+)\s*m\s*([0-9]+(?:\.[0-9]+)?)\s*s/i);
  if (minSecMatch) {
    return Math.max(5, Math.ceil(Number(minSecMatch[1]) * 60 + Number(minSecMatch[2])));
  }
  // e.g. "retry in 85.4s" or "retry after 90 seconds"
  const retryInMatch = text.match(/retry\s+(?:in|after)\s+([0-9]+(?:\.[0-9]+)?)\s*(?:s|sec|seconds?)\b/i);
  if (retryInMatch) {
    return Math.max(5, Math.ceil(Number(retryInMatch[1])));
  }
  const retryMinMatch = text.match(/retry\s+(?:in|after)\s+([0-9]+(?:\.[0-9]+)?)\s*(?:m|min|minutes?)\b/i);
  if (retryMinMatch) {
    return Math.max(30, Math.ceil(Number(retryMinMatch[1]) * 60));
  }
  // e.g. "retryDelay": "95s" or "retryDelay": {"seconds": 95}
  const delayStrMatch = text.match(/retryDelay["']?\s*[:=]\s*["']?([0-9]+(?:\.[0-9]+)?)\s*s/i);
  if (delayStrMatch) {
    return Math.max(5, Math.ceil(Number(delayStrMatch[1])));
  }
  const delayObjMatch = text.match(/retryDelay["']?\s*[:=]\s*\{[^}]*?"seconds"\s*:\s*([0-9]+)/i);
  if (delayObjMatch) {
    return Math.max(5, Number(delayObjMatch[1]));
  }
  return null;
}

function formatDurationJaServer(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  if (mins > 0) {
    return `${mins}分${secs > 0 ? `${secs}秒` : ''}`;
  }
  return `${secs}秒`;
}

function analyzeRateLimitError(err: any, isRateLimit429: boolean) {
  const text = safeSerializeError(err);
  const headerSec = parseRetryAfterHeader(err);
  const textSec = extractDurationSecondsFromText(text);
  const apiSeconds = headerSec ?? textSec;

  const isDaily = /(PerDay|per_day|RequestsPerDay|TokensPerDay|GenerateRequestsPerDay|\bRPD\b|daily\s+limit|daily\s+quota|per\s+day)/i.test(
    text
  );
  const isMinute = /(PerMinute|per_minute|RequestsPerMinute|TokensPerMinute|\bRPM\b|\bTPM\b|per\s+minute)/i.test(
    text
  );
  const isTokenLimit = /(TokensPerMinute|InputTokens|OutputTokens|\bTPM\b|token)/i.test(text);
  const quotaWindow: 'day' | 'minute' | 'unknown' = isDaily ? 'day' : isMinute ? 'minute' : 'unknown';

  const quotaDetail = isDaily
    ? '1日あたりの利用上限（RPD）に到達'
    : isTokenLimit
      ? '1分あたりのトークン処理上限（TPM）に到達'
      : isMinute
        ? '1分あたりのリクエスト上限（RPM）に到達'
        : 'APIの連続利用上限（無料枠/共有枠の制限）に到達';

  if (!isRateLimit429) {
    const retryAfterSeconds = Math.max(10, apiSeconds ?? 20);
    return {
      retryAfterSeconds,
      retryAfterSource: apiSeconds !== null ? ('api' as const) : ('backoff' as const),
      consecutiveRateLimits: rateLimitState.consecutive429Count,
      quotaWindow,
      quotaDetail: 'AIサーバー一時混雑（503）',
      retryAtIso: new Date(Date.now() + retryAfterSeconds * 1000).toISOString(),
    };
  }

  const now = Date.now();
  // If another 429 hits within 15 minutes without a successful run, 60s was not enough -> escalate
  if (now - rateLimitState.last429AtMs < 15 * 60 * 1000) {
    rateLimitState.consecutive429Count += 1;
  } else {
    rateLimitState.consecutive429Count = 1;
  }
  rateLimitState.last429AtMs = now;

  const backoffSchedule = [60, 120, 240, 300];
  const scheduledFloor =
    backoffSchedule[Math.min(rateLimitState.consecutive429Count - 1, backoffSchedule.length - 1)];
  const dailyFloor = quotaWindow === 'day' ? 300 : 0;

  const effectiveFloor = Math.max(scheduledFloor, dailyFloor);
  const retryAfterSeconds = apiSeconds !== null ? Math.max(apiSeconds, effectiveFloor) : effectiveFloor;
  const retryAfterSource: 'api' | 'backoff' =
    apiSeconds !== null && apiSeconds >= effectiveFloor ? 'api' : 'backoff';

  rateLimitState.blockedUntilMs = now + retryAfterSeconds * 1000;

  return {
    retryAfterSeconds,
    retryAfterSource,
    consecutiveRateLimits: rateLimitState.consecutive429Count,
    quotaWindow,
    quotaDetail,
    retryAtIso: new Date(rateLimitState.blockedUntilMs).toISOString(),
  };
}

function getModelCandidates() {
  const now = Date.now();
  const candidates: Array<{ model: string; thinkingLevel: ThinkingLevel; label: string }> = [];
  if (now >= rateLimitState.h4BlockedUntilMs) {
    candidates.push({
      model: 'gemini-4-hydrogen',
      thinkingLevel: ThinkingLevel.LOW,
      label: '標準モデル（gemini-4-hydrogen）',
    });
  }
  candidates.push({
    model: 'gemini-3.1-flash-lite',
    thinkingLevel: ThinkingLevel.MINIMAL,
    label: '軽量高速モデル（gemini-3.1-flash-lite）',
  });
  return candidates;
}

function isRateOrAvailabilityError(err: any): { is429: boolean; is503: boolean } {
  const code = Number(err?.status || err?.code || 0);
  const msg = String(err?.message || '');
  const is429 = code === 429 || msg.includes('RESOURCE_EXHAUSTED');
  const is503 = code === 503 || msg.includes('UNAVAILABLE') || msg.includes('high demand');
  return { is429, is503 };
}

function preparePromptContext(body: any) {
  const rawName = typeof body?.name === 'string' ? body.name.trim() : '';
  const municipalityType = typeof body?.municipalityType === 'string' ? body.municipalityType : 'auto';
  const regionFlavor = typeof body?.regionFlavor === 'string' ? body.regionFlavor : 'auto';
  const populationScale = typeof body?.populationScale === 'string' ? body.populationScale : 'auto';
  const customDetails =
    typeof body?.customDetails === 'string' ? body.customDetails.trim().slice(0, 400) : '';

  const effectiveType = populationScale === 'under_city_threshold' ? '市' : municipalityType;

  const typeDirective =
    effectiveType === 'auto'
      ? '入力名に既に「市」「町」「村」が含まれていればそれを尊重し、含まれていなければ名前の響きや想定規模に応じて最も似合う「市」「町」「村」を1つ決定してください。'
      : `自治体種別は必ず「${effectiveType}」として生成してください。`;

  const flavorDirective = REGION_FLAVOR_PROMPTS[regionFlavor] || REGION_FLAVOR_PROMPTS.auto;
  const scaleDirective = POPULATION_SCALE_PROMPTS[populationScale] || POPULATION_SCALE_PROMPTS.auto;
  const customDetailsSection = customDetails
    ? `\nユーザー指定の特徴・詳細リクエスト（以下の要望を人口・地形・産業・鉄道・歴史・観光・市町村章へ矛盾なく反映してください）:\n「${customDetails}」`
    : '';

  const systemInstruction = `あなたは日本の自治省・国土地理院・自治体広報誌の編集長を兼ねた架空地理・都市計画アーカイブの専門家です。
ユーザーが入力した名前から、実在の日本の市町村要覧のように細部まで矛盾なく整合した「架空の日本の市町村」を1つ創作してください。
消費トークンと待機時間を抑えるため、各解説文は簡潔・明瞭で密度の高い表現にまとめ、冗長な記述は避けてください。

【重要な整合性ルール】
1. 市町村章（emblem.svgPaths）：
   - 200×200のSVG viewBox（中心 100,100）に、日本の実際の市町村章のような洗練された幾何学的シンボルを3〜5個のSVGパスで設計してください。
   - すべての座標は x: 24..176, y: 24..176 の範囲に収め、切り抜き（ネガティブスペース）が必要な箇所は role: "cutout" にしてください。
2. 人口・市制施行ライン（5万人要件）と歴史・鉄道の連動：
   - 1960年から2025年、および2035年推計までの人口変遷は、歴史年表（鉄道開通、団地開発、合併、産業変化など）と辻褄が合うように増減させ、2025年の人口と demographics.population を一致させてください。
   - 地方自治法第8条における「市」の原則ライン（人口5万人）を踏まえ、人口5万人未満の「市」の場合は、全盛期に5万人以上で市制施行しその後減少した経緯や、合併特例法により市制施行した経緯を legalStatusNote と歴史年表・人口グラフに反映してください。
3. 地図座標（mapData / railways / tourism）と住宅・隣町接続：
   - 地図キャンバスは 幅 1000 × 高さ 700 です。すべての駅・山・地区・住宅地・観光名所は x: 90..910, y: 80..620 に配置してください。
   - residentialAreas（住宅地エリア）を4〜5箇所、駅周辺（dense）や郊外（suburban）、農村部（rural）に配置し、海や湖・山頂と重ならないようにしてください。
   - neighbors（隣接自治体）を3〜4個設定し、地図の外縁（edgeX/edgeY）に向けて roads や鉄道が接続する設定にしてください。
   - sea（海）や lake（湖）を置く場合は、端（例：南側 y: 520..700 や東側 x: 760..1000）に閉じた領域（末尾 Z）として描き、陸上の駅・住宅地・観光地と重ならないようにしてください。
   - 鉄道（railways.lines）は2路線（各4〜5駅）とし、始発駅から終着駅へ滑らかなルートを描く座標にしてください。`;

  const prompt = `次の名前をもとに、架空の日本の市町村の完全な要覧データを日本語で生成してください。

入力名: 「${rawName}」
${typeDirective}
地域テイスト指定: ${flavorDirective}
人口規模・市制施行要件指定: ${scaleDirective}${customDetailsSection}`;

  return { rawName, effectiveType, populationScale, systemInstruction, prompt };
}

function computeStreamProgress(accumulatedText: string): { step: number; percent: number; label: string } {
  const hasTourism = accumulatedText.includes('"tourism"');
  const hasHistory = accumulatedText.includes('"history"');
  const hasRailways = accumulatedText.includes('"railways"');
  const hasMapData = accumulatedText.includes('"mapData"');
  const hasCharacteristics = accumulatedText.includes('"characteristics"');
  const hasDemographics = accumulatedText.includes('"demographics"');

  if (hasTourism) {
    return { step: 5, percent: 94, label: '郷土史年表と観光名所案内を編纂しています...' };
  }
  if (hasHistory || hasRailways) {
    return { step: 4, percent: 80, label: '鉄道路線網と歴史年表を構成しています...' };
  }
  if (hasMapData) {
    return { step: 4, percent: 66, label: '等高線・住宅街区・隣町接続の地図座標を測量しています...' };
  }
  if (hasCharacteristics) {
    return { step: 3, percent: 50, label: 'まちの特色・気候・主要産業・名産品を整理しています...' };
  }
  if (hasDemographics) {
    return { step: 2, percent: 34, label: '国勢調査データ・市制基準・長期人口変遷を推計しています...' };
  }
  if (accumulatedText.length > 80) {
    return { step: 1, percent: 20, label: '市町村章の造形意匠と基本プロファイルを設計しています...' };
  }
  return { step: 1, percent: 10, label: 'AIモデルへ接続し、自治体構成を開始しています...' };
}

app.post('/api/municipality/generate-stream', async (req: Request, res: Response) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(500).json({
      error: 'GEMINI_API_KEY が設定されていません。Settings > Secrets から API キーを確認してください。',
    });
    return;
  }

  const { rawName, effectiveType, populationScale, systemInstruction, prompt } = preparePromptContext(req.body);
  if (!rawName || rawName.length > 30) {
    res.status(400).json({ error: '市町村名（1〜30文字）を入力してください。' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  const sendEvent = (event: string, data: unknown) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const startedAt = Date.now();
  let lastPercent = 8;
  let lastStep = 1;
  let lastLabel = 'AIモデルへ接続し、自治体構成を開始しています...';

  sendEvent('progress', { step: lastStep, percent: lastPercent, label: lastLabel, elapsedSec: 0 });

  const heartbeat = setInterval(() => {
    if (clientClosed) return;
    const elapsedSec = Math.round((Date.now() - startedAt) / 1000);
    // Gentle progress creep up to 18% while waiting for first tokens, never looping backwards
    if (lastPercent < 18) {
      lastPercent = Math.min(18, lastPercent + 2);
    }
    sendEvent('progress', { step: lastStep, percent: lastPercent, label: lastLabel, elapsedSec });
  }, 2000);

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const timeoutMs = 85000;
  const timeoutHandle = setTimeout(() => {
    if (!clientClosed && !res.writableEnded) {
      clearInterval(heartbeat);
      sendEvent('error', {
        status: 504,
        retryAfterSeconds: 10,
        error: '生成処理がタイムアウトしました（85秒）。混雑している可能性があるため、少し時間を置いて再試行してください。',
      });
      res.end();
    }
  }, timeoutMs);

  try {
    const candidates = getModelCandidates();
    let fullText = '';
    let usedModel = candidates[0].model;
    let lastAttemptErr: any = null;

    for (let idx = 0; idx < candidates.length; idx++) {
      const candidate = candidates[idx];
      usedModel = candidate.model;
      fullText = '';
      if (idx > 0) {
        lastLabel = `標準モデルの上限に近いため、${candidate.label}へ自動切替して生成しています...`;
        sendEvent('progress', {
          step: lastStep,
          percent: Math.max(lastPercent, 14),
          label: lastLabel,
          elapsedSec: Math.round((Date.now() - startedAt) / 1000),
        });
      }

      try {
        const stream = await ai.models.generateContentStream({
          model: candidate.model,
          contents: prompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: MUNICIPALITY_SCHEMA,
            thinkingConfig: {
              thinkingLevel: candidate.thinkingLevel,
            },
          },
        });

        for await (const chunk of stream) {
          if (clientClosed || res.writableEnded) break;
          const chunkText = chunk?.text ?? '';
          if (chunkText) {
            fullText += chunkText;
            const p = computeStreamProgress(fullText);
            if (p.percent > lastPercent || p.step > lastStep) {
              lastPercent = Math.max(lastPercent, p.percent);
              lastStep = Math.max(lastStep, p.step);
              lastLabel = p.label;
              sendEvent('progress', {
                step: lastStep,
                percent: lastPercent,
                label: lastLabel,
                elapsedSec: Math.round((Date.now() - startedAt) / 1000),
              });
            }
          }
        }
        lastAttemptErr = null;
        break;
      } catch (candidateErr: any) {
        lastAttemptErr = candidateErr;
        const { is429, is503 } = isRateOrAvailabilityError(candidateErr);
        if (candidate.model === 'gemini-4-hydrogen' && (is429 || is503)) {
          rateLimitState.h4BlockedUntilMs = Date.now() + 3 * 60 * 1000;
        }
        const hasNext = idx + 1 < candidates.length;
        if ((is429 || is503) && hasNext && !clientClosed) {
          continue;
        }
        throw candidateErr;
      }
    }

    if (lastAttemptErr) {
      throw lastAttemptErr;
    }

    clearTimeout(timeoutHandle);
    clearInterval(heartbeat);

    if (clientClosed || res.writableEnded) return;

    const trimmed = fullText.trim();
    if (!trimmed) {
      sendEvent('error', {
        status: 502,
        retryAfterSeconds: 10,
        error: 'AIからの応答が空でした。もう一度お試しください。',
      });
      res.end();
      return;
    }

    let parsed: any;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      sendEvent('error', {
        status: 502,
        retryAfterSeconds: 5,
        error: '生成データが途中で途切れたため解析できませんでした。「再試行する」を押してもう一度お試しください。',
      });
      res.end();
      return;
    }

    resetRateLimitState(usedModel);
    const normalized = sanitizeAndNormalizeProfile(parsed, rawName, effectiveType, populationScale);
    sendEvent('progress', {
      step: 5,
      percent: 100,
      label: '自治体要覧の編纂が完了しました。',
      elapsedSec: Math.round((Date.now() - startedAt) / 1000),
    });
    sendEvent('complete', { municipality: normalized });
    res.end();
  } catch (err: any) {
    clearTimeout(timeoutHandle);
    clearInterval(heartbeat);
    if (clientClosed || res.writableEnded) return;

    console.error('Gemini Stream Error:', err);
    const message = String(err?.message || '市町村データの生成中にエラーが発生しました。');
    const status = Number(err?.status || err?.code) || 500;

    if (status === 403 || status === 400) {
      sendEvent('error', {
        status,
        error: `APIリクエストエラー (${status}): Settings > Secrets で API キー設定をご確認ください。`,
      });
      res.end();
      return;
    }
    if (status === 429 || message.includes('RESOURCE_EXHAUSTED')) {
      const rl = analyzeRateLimitError(err, true);
      const durationLabel = formatDurationJaServer(rl.retryAfterSeconds);
      const errorText =
        rl.consecutiveRateLimits >= 2
          ? `利用上限（レート制限）が継続しているため待機時間を延長しています。あと ${rl.retryAfterSeconds}秒（約${durationLabel}）後に再実行できます。`
          : `利用上限（レート制限）に達しています。あと ${rl.retryAfterSeconds}秒（約${durationLabel}）後に再実行できます。`;
      sendEvent('error', {
        status: 429,
        ...rl,
        error: errorText,
      });
      res.end();
      return;
    }
    if (status === 503 || message.includes('UNAVAILABLE')) {
      const rl = analyzeRateLimitError(err, false);
      sendEvent('error', {
        status: 503,
        ...rl,
        error: `AIサーバーが一時的に混雑しています。あと ${rl.retryAfterSeconds}秒ほど待ってから再試行してください。`,
      });
      res.end();
      return;
    }
    sendEvent('error', {
      status: 500,
      retryAfterSeconds: 5,
      error: `生成に失敗しました: ${message}`,
    });
    res.end();
  }
});

app.post('/api/municipality/generate', async (req: Request, res: Response) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(500).json({
      error: 'GEMINI_API_KEY が設定されていません。Settings > Secrets から API キーを確認してください。',
    });
    return;
  }

  const { rawName, effectiveType, populationScale, systemInstruction, prompt } = preparePromptContext(req.body);

  if (!rawName || rawName.length > 30) {
    res.status(400).json({ error: '市町村名（1〜30文字）を入力してください。' });
    return;
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  try {
    const candidates = getModelCandidates();
    let response: any = null;
    let lastError: any = null;
    let usedModel = candidates[0].model;

    for (let idx = 0; idx < candidates.length; idx++) {
      const candidate = candidates[idx];
      usedModel = candidate.model;
      try {
        response = await ai.models.generateContent({
          model: candidate.model,
          contents: prompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: MUNICIPALITY_SCHEMA,
            thinkingConfig: {
              thinkingLevel: candidate.thinkingLevel,
            },
          },
        });
        lastError = null;
        break;
      } catch (attemptErr: any) {
        lastError = attemptErr;
        const { is429, is503 } = isRateOrAvailabilityError(attemptErr);
        if (candidate.model === 'gemini-4-hydrogen' && (is429 || is503)) {
          rateLimitState.h4BlockedUntilMs = Date.now() + 3 * 60 * 1000;
        }
        if ((is429 || is503) && idx + 1 < candidates.length) {
          continue;
        }
        throw attemptErr;
      }
    }

    if (!response) {
      throw lastError || new Error('Empty response');
    }

    const jsonText = (response.text ?? '').trim();
    if (!jsonText) {
      res.status(502).json({ error: 'AIからの応答が空でした。もう一度お試しください。' });
      return;
    }

    const parsed = JSON.parse(jsonText);
    resetRateLimitState(usedModel);
    const normalized = sanitizeAndNormalizeProfile(parsed, rawName, effectiveType, populationScale);
    res.json({ municipality: normalized });
  } catch (err: any) {
    console.error('Gemini API error:', err);
    const message = err?.message || '市町村データの生成中にエラーが発生しました。';
    const status = Number(err?.status) || 500;
    if (status === 403 || status === 400) {
      res.status(status).json({
        error: `APIリクエストエラー (${status}): Settings > Secrets で API キー設定をご確認ください。`,
      });
      return;
    }
    if (status === 429 || String(message).includes('RESOURCE_EXHAUSTED')) {
      const rl = analyzeRateLimitError(err, true);
      const durationLabel = formatDurationJaServer(rl.retryAfterSeconds);
      res.status(429).json({
        ...rl,
        error: `利用上限（レート制限）に達しています。あと ${rl.retryAfterSeconds}秒（約${durationLabel}）後に再実行できます。`,
      });
      return;
    }
    if (status === 503 || String(message).includes('UNAVAILABLE')) {
      const rl = analyzeRateLimitError(err, false);
      res.status(503).json({
        ...rl,
        error: `AIサーバーが一時的に混雑しています。あと ${rl.retryAfterSeconds}秒ほど待ってから再試行してください。`,
      });
      return;
    }
    res.status(500).json({ error: `生成に失敗しました: ${message}` });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
