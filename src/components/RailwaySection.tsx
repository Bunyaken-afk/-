import { useState } from 'react';
import { MapPin, TrainFront } from 'lucide-react';
import type { MunicipalityProfile, RailwayLine, RailwayStation } from '../types/municipality';

interface RailwaySectionProps {
  railways: MunicipalityProfile['railways'];
  onFocusStationOnMap: (line: RailwayLine, station: RailwayStation) => void;
}

export function RailwaySection({ railways, onFocusStationOnMap }: RailwaySectionProps) {
  const [activeLineIdx, setActiveLineIdx] = useState(0);
  const [selectedStationIdx, setSelectedStationIdx] = useState(0);

  const lines = railways.lines;
  const activeLine = lines[activeLineIdx] ?? lines[0];

  if (!activeLine) {
    return (
      <div className="p-6 border border-[#E4DFD6] rounded-lg text-sm text-[#78716C]">
        鉄道データがありません。
      </div>
    );
  }

  const stations = activeLine.stations;
  const safeStIdx = Math.min(selectedStationIdx, Math.max(0, stations.length - 1));
  const currentStation = stations[safeStIdx];
  const prevStation = safeStIdx > 0 ? stations[safeStIdx - 1] : null;
  const nextStation = safeStIdx < stations.length - 1 ? stations[safeStIdx + 1] : null;

  return (
    <div className="space-y-6">
      <p className="text-sm sm:text-base leading-relaxed text-[#44403C] max-w-3xl">
        {railways.overview}
      </p>

      {/* Line Selector Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#E4DFD6] pb-3">
        {lines.map((line, idx) => {
          const isActive = idx === activeLineIdx;
          return (
            <button
              key={line.id}
              type="button"
              onClick={() => {
                setActiveLineIdx(idx);
                setSelectedStationIdx(0);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-[#1C1917] text-white border-[#1C1917]'
                  : 'bg-white text-[#44403C] border-[#D6D1C7] hover:bg-[#F5F2EB]'
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: line.color }}
              />
              <span>{line.name}</span>
              <span className="font-mono text-[11px] opacity-75">{line.lineCode}</span>
            </button>
          );
        })}
      </div>

      {/* Active Line Detail + Authentic Station Signboard */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Route Diagram */}
        <div className="lg:col-span-7 border border-[#E4DFD6] bg-white rounded-lg p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-[#EFECE5]">
            <div>
              <div className="text-xs text-[#78716C]">
                {activeLine.operator} · 輸送規模 {activeLine.dailyRidership}
              </div>
              <h3 className="font-serif text-lg font-semibold text-[#1C1917] mt-0.5">
                {activeLine.name} 路線図
              </h3>
            </div>
            <span className="font-mono text-xs text-[#57534E]">
              全 {stations.length} 駅
            </span>
          </div>

          <p className="text-sm text-[#44403C] leading-relaxed">
            {activeLine.description}
          </p>

          {/* Horizontal / Wrapping Station Track */}
          <div className="pt-2 space-y-2">
            {stations.map((st, idx) => {
              const isSelected = idx === safeStIdx;
              const isLast = idx === stations.length - 1;
              return (
                <div key={st.stationNumber + idx} className="relative flex items-stretch gap-4">
                  {/* Vertical track spine */}
                  <div className="flex flex-col items-center w-6 shrink-0">
                    <div
                      className={`w-0.5 flex-1 ${idx === 0 ? 'bg-transparent' : ''}`}
                      style={idx === 0 ? undefined : { backgroundColor: activeLine.color }}
                    />
                    <button
                      type="button"
                      onClick={() => setSelectedStationIdx(idx)}
                      aria-label={`${st.name}駅を選択`}
                      className="w-4 h-4 rounded-full border-2 bg-white shrink-0 transition-transform cursor-pointer"
                      style={{
                        borderColor: activeLine.color,
                        transform: isSelected ? 'scale(1.25)' : 'scale(1)',
                        backgroundColor: isSelected ? activeLine.color : '#FFFFFF',
                      }}
                    />
                    <div
                      className={`w-0.5 flex-1 ${isLast ? 'bg-transparent' : ''}`}
                      style={isLast ? undefined : { backgroundColor: activeLine.color }}
                    />
                  </div>

                  {/* Station Row Button */}
                  <button
                    type="button"
                    onClick={() => setSelectedStationIdx(idx)}
                    className={`flex-1 text-left px-3.5 py-2.5 rounded-md border transition-colors my-1 flex items-center justify-between gap-3 cursor-pointer ${
                      isSelected
                        ? 'bg-[#FBF9F5] border-[#1C1917]'
                        : 'bg-white border-[#EFECE5] hover:border-[#D6D1C7]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-[#78716C] tabular-nums shrink-0">
                          {st.stationNumber}
                        </span>
                        <span className="font-semibold text-sm text-[#1C1917] truncate">
                          {st.name}
                        </span>
                        <span className="text-xs text-[#78716C] truncate">
                          （{st.reading}）
                        </span>
                      </div>
                      {st.transfers.length > 0 && (
                        <div className="text-[11px] text-[#57534E] mt-0.5 truncate">
                          乗換: {st.transfers.join(' · ')}
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-mono text-xs tabular-nums text-[#57534E]">
                        {st.dailyPassengers.toLocaleString('ja-JP')} 人/日
                      </span>
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Authentic Japanese Station Signboard (駅名標) & Station Detail */}
        {currentStation && (
          <div className="lg:col-span-5 space-y-4">
            <div className="border border-[#D6D1C7] bg-white rounded-lg overflow-hidden">
              {/* Signboard Header */}
              <div className="px-5 py-3 bg-[#FAF8F4] border-b border-[#E4DFD6] flex items-center justify-between text-xs text-[#57534E]">
                <span className="inline-flex items-center gap-1.5">
                  <TrainFront className="w-3.5 h-3.5" style={{ color: activeLine.color }} />
                  <span>駅名標プレビュー</span>
                </span>
                <span className="font-mono">{currentStation.stationNumber}</span>
              </div>

              {/* Japanese Ekimeihyo (駅名標) */}
              <div className="p-6 bg-white">
                <div className="border border-[#D6D1C7] rounded-md overflow-hidden">
                  <div className="px-5 pt-5 pb-4 text-center space-y-1">
                    <div className="text-xs text-[#78716C] tracking-widest">
                      {currentStation.reading}
                    </div>
                    <div className="font-serif text-3xl font-bold tracking-wider text-[#1C1917]">
                      {currentStation.name}
                    </div>
                    <div className="text-[11px] font-mono text-[#78716C] uppercase tracking-widest">
                      {activeLine.name}
                    </div>
                  </div>

                  {/* Line Color Band with Prev / Next */}
                  <div
                    className="px-4 py-2 text-white flex items-center justify-between text-xs font-medium"
                    style={{ backgroundColor: activeLine.color }}
                  >
                    <span className="truncate max-w-[42%]">
                      {prevStation ? `◀ ${prevStation.name}` : '始発駅'}
                    </span>
                    <span className="font-mono text-[11px] opacity-90 shrink-0">
                      {currentStation.stationNumber}
                    </span>
                    <span className="truncate max-w-[42%] text-right">
                      {nextStation ? `${nextStation.name} ▶` : '終着駅'}
                    </span>
                  </div>
                </div>

                {/* Station Description */}
                <div className="mt-5 space-y-4">
                  <p className="text-sm leading-relaxed text-[#44403C]">
                    {currentStation.description}
                  </p>

                  <dl className="divide-y divide-[#EFECE5] text-xs border-t border-[#EFECE5]">
                    <div className="py-2 flex justify-between">
                      <dt className="text-[#78716C]">1日平均乗降人員</dt>
                      <dd className="font-mono tabular-nums font-medium text-[#1C1917]">
                        {currentStation.dailyPassengers.toLocaleString('ja-JP')} 人
                      </dd>
                    </div>
                    <div className="py-2 flex justify-between">
                      <dt className="text-[#78716C]">駅種別</dt>
                      <dd className="text-[#1C1917]">
                        {currentStation.isMajor ? '主要拠点駅' : '一般駅'}
                      </dd>
                    </div>
                  </dl>

                  <button
                    type="button"
                    onClick={() => onFocusStationOnMap(activeLine, currentStation)}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-[#1E3A8A] rounded-md hover:bg-[#1E40AF] transition-colors cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>この駅を地図上で確認する</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
