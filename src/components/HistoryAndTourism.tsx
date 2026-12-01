import { MapPin } from 'lucide-react';
import type { MunicipalityProfile, TouristSpot } from '../types/municipality';

interface HistoryAndTourismProps {
  history: MunicipalityProfile['history'];
  tourism: MunicipalityProfile['tourism'];
  onFocusSpotOnMap: (spot: TouristSpot) => void;
}

export function HistoryAndTourism({
  history,
  tourism,
  onFocusSpotOnMap,
}: HistoryAndTourismProps) {
  return (
    <div className="space-y-16">
      {/* History Section */}
      <section id="history-section" className="scroll-mt-24 space-y-8">
        <div className="border-b border-[#D6D1C7] pb-4">
          <div className="text-xs font-mono tracking-widest text-[#78716C]">
            06 · CHRONICLE & ETYMOLOGY
          </div>
          <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#1C1917] mt-1">
            沿革・歴史と地名の由来
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Etymology Editorial Block */}
          <div className="lg:col-span-4 border border-[#E4DFD6] bg-white rounded-lg p-6 space-y-3">
            <h3 className="font-serif text-lg font-semibold text-[#1C1917]">
              地名の由来
            </h3>
            <p className="text-sm leading-relaxed text-[#44403C]">
              {history.etymology}
            </p>
          </div>

          {/* Chronological Timeline */}
          <div className="lg:col-span-8 border border-[#E4DFD6] bg-white rounded-lg p-6">
            <h3 className="font-serif text-lg font-semibold text-[#1C1917] pb-4 border-b border-[#EFECE5]">
              自治体の歩み（年表）
            </h3>
            <ol className="divide-y divide-[#EFECE5]">
              {history.timeline.map((item, idx) => (
                <li key={idx} className="py-4 grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-5">
                  <div className="sm:col-span-3">
                    <div className="font-mono text-sm font-semibold tabular-nums text-[#1E3A8A]">
                      {item.year}
                    </div>
                    <div className="text-xs text-[#78716C] mt-0.5">{item.era}</div>
                  </div>
                  <div className="sm:col-span-9 space-y-1">
                    <h4 className="font-serif text-base font-semibold text-[#1C1917]">
                      {item.title}
                    </h4>
                    <p className="text-sm leading-relaxed text-[#44403C]">
                      {item.description}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* Tourism Section */}
      <section id="tourism-section" className="scroll-mt-24 space-y-8">
        <div className="border-b border-[#D6D1C7] pb-4">
          <div className="text-xs font-mono tracking-widest text-[#78716C]">
            07 · SIGHTSEEING & LANDMARKS
          </div>
          <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#1C1917] mt-1">
            観光名所・見どころ案内
          </h2>
        </div>

        <p className="text-sm sm:text-base leading-relaxed text-[#44403C] max-w-3xl">
          {tourism.overview}
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {tourism.spots.map((spot, idx) => (
            <article
              key={spot.id}
              className="border border-[#E4DFD6] bg-white rounded-lg p-6 flex flex-col justify-between gap-5"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs text-[#78716C]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono font-semibold text-[#9A3412] tabular-nums">
                      0{idx + 1}.
                    </span>
                    <span className="truncate">{spot.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">見頃: {spot.bestSeason}</span>
                  </div>
                </div>

                <div>
                  <h3 className="font-serif text-xl font-semibold text-[#1C1917]">
                    {spot.name}
                  </h3>
                  {spot.reading && (
                    <div className="text-xs text-[#78716C] mt-0.5">{spot.reading}</div>
                  )}
                </div>

                <p className="text-sm leading-relaxed text-[#44403C]">
                  {spot.description}
                </p>

                <div className="p-3.5 bg-[#FBF9F5] border border-[#EFECE5] rounded-md text-xs leading-relaxed text-[#44403C]">
                  <span className="font-semibold text-[#1C1917]">おすすめの楽しみ方：</span>
                  {spot.highlight}
                </div>
              </div>

              <div className="pt-3 border-t border-[#EFECE5] flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-[#57534E]">{spot.access}</span>
                <button
                  type="button"
                  onClick={() => onFocusSpotOnMap(spot)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E3A8A] border border-[#D6D1C7] bg-[#FBF9F5] rounded-md hover:bg-[#1E3A8A] hover:text-white hover:border-[#1E3A8A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>地図で位置を見る</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
