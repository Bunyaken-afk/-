import { useState } from 'react';
import type { MunicipalityProfile } from '../types/municipality';

interface PopulationChartProps {
  demographics: MunicipalityProfile['demographics'];
  municipalityType: MunicipalityProfile['identity']['type'];
  primaryColor: string;
}

export function PopulationChart({
  demographics,
  municipalityType,
  primaryColor,
}: PopulationChartProps) {
  const history = demographics.populationHistory;
  const [selectedIndex, setSelectedIndex] = useState<number>(
    Math.max(
      0,
      history.findIndex((h) => h.year >= 2020) !== -1
        ? history.findIndex((h) => h.year >= 2020)
        : history.length - 1
    )
  );

  if (history.length === 0) {
    return (
      <div className="p-8 border border-[#E4DFD6] rounded-lg text-sm text-[#78716C]">
        人口推移データがありません。
      </div>
    );
  }

  const cityThreshold = demographics.cityThreshold ?? 50000;
  const width = 760;
  const height = 290;
  const padLeft = 66;
  const padRight = 32;
  const padTop = 34;
  const padBottom = 46;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const pops = history.map((d) => d.population);
  const minPop = Math.min(...pops);
  const maxPop = Math.max(...pops);

  // Include 50,000 threshold line if it is a 市 or if population approaches/exceeds 25,000
  const showThresholdLine =
    municipalityType === '市' || maxPop >= 25000;

  const effectiveMax = showThresholdLine ? Math.max(maxPop, cityThreshold) : maxPop;
  const effectiveMin = showThresholdLine && minPop > cityThreshold ? Math.min(minPop, cityThreshold) : minPop;
  const range = Math.max(100, effectiveMax - effectiveMin);
  const yMin = Math.max(0, Math.floor((effectiveMin - range * 0.16) / 100) * 100);
  const yMax = Math.ceil((effectiveMax + range * 0.14) / 100) * 100;
  const ySpan = Math.max(100, yMax - yMin);

  const coords = history.map((pt, idx) => {
    const x =
      history.length === 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (history.length - 1)) * plotW;
    const y = padTop + plotH - ((pt.population - yMin) / ySpan) * plotH;
    return { x, y, pt };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const yTicks = 4;
  const tickValues = Array.from({ length: yTicks + 1 }, (_, i) =>
    Math.round(yMin + (ySpan * i) / yTicks)
  );

  const thresholdY =
    showThresholdLine && cityThreshold >= yMin && cityThreshold <= yMax
      ? padTop + plotH - ((cityThreshold - yMin) / ySpan) * plotH
      : null;

  const active = history[selectedIndex] ?? history[history.length - 1];
  const prev = selectedIndex > 0 ? history[selectedIndex - 1] : null;
  const deltaPercent = prev
    ? (((active.population - prev.population) / prev.population) * 100).toFixed(1)
    : null;

  const accent = primaryColor || '#1E3A8A';
  const isUnderCityLine = municipalityType === '市' && demographics.population < cityThreshold;

  return (
    <div className="space-y-8">
      {/* Legal & Statutory City-Threshold Banner (市制施行ライン比較) */}
      {demographics.legalStatusNote && (
        <div className="border border-[#E4DFD6] bg-white rounded-lg p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#78716C]">
              <span className="font-mono">地方自治法 第8条（市制施行基準: 50,000人）</span>
              <span aria-hidden="true">·</span>
              <span className={isUnderCityLine ? 'font-semibold text-[#9A3412]' : 'font-medium text-[#1E3A8A]'}>
                {isUnderCityLine
                  ? '現在人口が市制施行基準（5万人）未満の市'
                  : municipalityType === '市'
                    ? '市制施行基準（5万人以上）を満たす市'
                    : `${municipalityType}としての規模区分`}
              </span>
            </div>
            <p className="text-sm leading-relaxed text-[#292524]">
              {demographics.legalStatusNote}
            </p>
          </div>
          {demographics.peakPopulation > 0 && (
            <div className="shrink-0 px-4 py-3 bg-[#FBF9F5] border border-[#EFECE5] rounded-md text-right">
              <div className="text-[11px] text-[#78716C]">推移内ピーク人口</div>
              <div className="font-mono text-lg font-semibold tabular-nums text-[#1C1917] mt-0.5">
                {demographics.peakPopulation.toLocaleString('ja-JP')} 人
              </div>
              <div className="text-[11px] font-mono text-[#78716C]">
                {demographics.peakYear}年時点
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Chart Container */}
      <div className="border border-[#E4DFD6] bg-white rounded-lg p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-3 pb-4 border-b border-[#EFECE5]">
          <div>
            <h3 className="font-serif text-lg font-semibold text-[#1C1917]">
              国勢調査・推計人口の長期変遷（1960年〜2035年）
            </h3>
            <p className="text-xs text-[#78716C] mt-1">
              グラフ上の各年次をクリックまたは選択すると、当時の背景と増減率を確認できます。
            </p>
          </div>
          <div className="text-right shrink-0">
            <div className="text-xs font-mono text-[#78716C]">
              {active.year}年（{active.eraLabel}）
            </div>
            <div className="flex items-baseline justify-end gap-2 mt-0.5">
              <span className="text-2xl font-mono font-semibold tabular-nums text-[#1C1917]">
                {active.population.toLocaleString('ja-JP')}
              </span>
              <span className="text-xs text-[#57534E]">人</span>
              {deltaPercent !== null && (
                <span
                  className={`text-xs font-mono tabular-nums ${
                    Number(deltaPercent) >= 0 ? 'text-[#14532D]' : 'text-[#9A3412]'
                  }`}
                >
                  ({Number(deltaPercent) >= 0 ? `+${deltaPercent}%` : `${deltaPercent}%`})
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full min-w-[560px] h-auto select-none"
            role="img"
            aria-label="人口変遷折れ線グラフ"
          >
            <defs>
              <linearGradient id="popAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={accent} stopOpacity="0.18" />
                <stop offset="100%" stopColor={accent} stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines */}
            {tickValues.map((val, idx) => {
              const y = padTop + plotH - ((val - yMin) / ySpan) * plotH;
              return (
                <g key={idx}>
                  <line
                    x1={padLeft}
                    x2={width - padRight}
                    y1={y}
                    y2={y}
                    stroke="#EFECE5"
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft - 10}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-[#78716C] text-[11px] font-mono tabular-nums"
                  >
                    {val.toLocaleString('ja-JP')}
                  </text>
                </g>
              );
            })}

            {/* 50,000 City Threshold Reference Line */}
            {thresholdY !== null && (
              <g>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={thresholdY}
                  y2={thresholdY}
                  stroke="#9A3412"
                  strokeWidth="1.25"
                  strokeDasharray="6 4"
                  strokeOpacity="0.7"
                />
                <text
                  x={width - padRight}
                  y={thresholdY - 6}
                  textAnchor="end"
                  className="fill-[#9A3412] text-[10.5px] font-medium"
                >
                  市制施行基準 (50,000人)
                </text>
              </g>
            )}

            {/* Area fill */}
            <path d={areaPath} fill="url(#popAreaGrad)" />

            {/* Line */}
            <path
              d={linePath}
              fill="none"
              stroke={accent}
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {/* Vertical guide for active point */}
            {coords[selectedIndex] && (
              <line
                x1={coords[selectedIndex].x}
                x2={coords[selectedIndex].x}
                y1={padTop}
                y2={padTop + plotH}
                stroke={accent}
                strokeWidth="1"
                strokeDasharray="3 3"
                strokeOpacity="0.45"
              />
            )}

            {/* Data points */}
            {coords.map((c, idx) => {
              const isSelected = idx === selectedIndex;
              const isForecast = c.pt.year >= 2030;
              return (
                <g
                  key={c.pt.year}
                  className="cursor-pointer"
                  onClick={() => setSelectedIndex(idx)}
                  onMouseEnter={() => setSelectedIndex(idx)}
                >
                  <circle cx={c.x} cy={c.y} r={16} fill="transparent" />
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={isSelected ? 6 : 4}
                    fill={isSelected ? accent : '#FFFFFF'}
                    stroke={accent}
                    strokeWidth={isSelected ? 2.5 : 2}
                    strokeDasharray={isForecast ? '2 1' : undefined}
                  />
                  <text
                    x={c.x}
                    y={padTop + plotH + 22}
                    textAnchor="middle"
                    className={`text-[11px] font-mono tabular-nums ${
                      isSelected ? 'fill-[#1C1917] font-semibold' : 'fill-[#78716C]'
                    }`}
                  >
                    {c.pt.year}
                  </text>
                  {isForecast && (
                    <text
                      x={c.x}
                      y={padTop + plotH + 35}
                      textAnchor="middle"
                      className="text-[9px] fill-[#78716C]"
                    >
                      推計
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        {/* Active milestone callout bar */}
        <div className="mt-4 pt-4 border-t border-[#EFECE5] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
          <div className="flex items-baseline gap-2.5">
            <span className="font-mono text-xs text-[#78716C] tabular-nums shrink-0">
              {active.year} · {active.eraLabel}
            </span>
            <span className="text-[#1C1917] font-medium">
              {active.event || '定常期における緩やかな人口推移'}
            </span>
          </div>
          <span className="text-xs text-[#78716C] shrink-0">
            調査年次別ポイント選択中
          </span>
        </div>
      </div>

      {/* Age structure & Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 border border-[#E4DFD6] bg-white rounded-lg p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div>
            <h4 className="font-serif text-base font-semibold text-[#1C1917]">
              年齢3区分別人口構成
            </h4>
            <p className="text-xs text-[#78716C] mt-1">
              総人口 {demographics.population.toLocaleString('ja-JP')} 人に対する割合
            </p>
          </div>

          <div className="space-y-3">
            <div className="w-full h-3.5 rounded-sm overflow-hidden flex bg-[#EFECE5]">
              <div
                style={{ width: `${demographics.youthRatePercent}%`, backgroundColor: '#0284C7' }}
                title={`年少人口 ${demographics.youthRatePercent}%`}
              />
              <div
                style={{ width: `${demographics.workingRatePercent}%`, backgroundColor: accent }}
                title={`生産年齢人口 ${demographics.workingRatePercent}%`}
              />
              <div
                style={{ width: `${demographics.agingRatePercent}%`, backgroundColor: '#B45309' }}
                title={`老年人口 ${demographics.agingRatePercent}%`}
              />
            </div>

            <dl className="divide-y divide-[#EFECE5] text-sm">
              <div className="py-2 flex items-center justify-between">
                <dt className="flex items-center gap-2 text-[#44403C]">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#0284C7]" />
                  <span>年少人口（0〜14歳）</span>
                </dt>
                <dd className="font-mono font-medium tabular-nums text-[#1C1917]">
                  {demographics.youthRatePercent.toFixed(1)}%
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between">
                <dt className="flex items-center gap-2 text-[#44403C]">
                  <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: accent }} />
                  <span>生産年齢人口（15〜64歳）</span>
                </dt>
                <dd className="font-mono font-medium tabular-nums text-[#1C1917]">
                  {demographics.workingRatePercent.toFixed(1)}%
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between">
                <dt className="flex items-center gap-2 text-[#44403C]">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#B45309]" />
                  <span>老年人口（65歳以上）</span>
                </dt>
                <dd className="font-mono font-medium tabular-nums text-[#1C1917]">
                  {demographics.agingRatePercent.toFixed(1)}%
                </dd>
              </div>
            </dl>
          </div>
        </div>

        <div className="lg:col-span-7 border border-[#E4DFD6] bg-white rounded-lg p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div>
            <h4 className="font-serif text-base font-semibold text-[#1C1917]">
              人口動態の推移と地域背景
            </h4>
            <p className="text-sm leading-relaxed text-[#44403C] mt-3">
              {demographics.populationSummary}
            </p>
          </div>

          <div className="overflow-x-auto pt-2 border-t border-[#EFECE5]">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="text-[#78716C] border-b border-[#EFECE5]">
                  <th className="py-2 pr-3 font-medium">調査年</th>
                  <th className="py-2 pr-3 font-medium">人口（人）</th>
                  <th className="py-2 font-medium">主な要因・トピック</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3EFE8]">
                {history.slice(0, 5).map((row, idx) => (
                  <tr
                    key={row.year}
                    onClick={() => setSelectedIndex(idx)}
                    className={`cursor-pointer transition-colors ${
                      selectedIndex === idx ? 'bg-[#F5F2EB]' : 'hover:bg-[#FAF8F4]'
                    }`}
                  >
                    <td className="py-1.5 pr-3 font-mono tabular-nums text-[#1C1917] whitespace-nowrap">
                      {row.year}年
                    </td>
                    <td className="py-1.5 pr-3 font-mono tabular-nums text-[#1C1917] whitespace-nowrap">
                      {row.population.toLocaleString('ja-JP')}
                    </td>
                    <td className="py-1.5 text-[#57534E] truncate max-w-[260px]">
                      {row.event || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
