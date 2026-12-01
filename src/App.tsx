import { useEffect, useRef, useState } from 'react';
import { Printer, Sparkles, Archive, AlertCircle, RotateCw } from 'lucide-react';
import { EmblemViewer } from './components/EmblemViewer';
import { PopulationChart } from './components/PopulationChart';
import { MunicipalMap } from './components/MunicipalMap';
import { RailwaySection } from './components/RailwaySection';
import { HistoryAndTourism } from './components/HistoryAndTourism';
import { SavedArchiveDrawer } from './components/SavedArchiveDrawer';
import type {
  MapFocusItem,
  MunicipalityProfile,
  MunicipalityTypeOption,
  PopulationScaleOption,
  RailwayLine,
  RailwayStation,
  RegionFlavorOption,
  TouristSpot,
} from './types/municipality';

const STORAGE_KEY = 'fictional_municipality_archive_v1';
const COOLDOWN_STORAGE_KEY = 'fictional_municipality_cooldown_v1';

interface CooldownInfo {
  untilMs: number;
  initialSeconds: number;
  status: number;
  consecutiveRateLimits: number;
  retryAfterSource: 'api' | 'backoff';
  quotaWindow: 'day' | 'minute' | 'unknown';
  quotaDetail?: string;
}

const SAMPLE_NAMES = ['蒼川', '霧ヶ峰', '星見野', '新湊川', '茜台'];

function formatDurationJa(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  if (mins > 0) {
    return `${mins}分${secs > 0 ? `${secs}秒` : ''}`;
  }
  return `${secs}秒`;
}

const FLAVOR_OPTIONS: Array<{ id: RegionFlavorOption; label: string }> = [
  { id: 'auto', label: 'おまかせ' },
  { id: 'coastal', label: '海沿い・港町' },
  { id: 'mountain', label: '山間・温泉地' },
  { id: 'academic', label: '学園・研究都市' },
  { id: 'historic', label: '城下町・歴史' },
  { id: 'futuristic', label: '臨海・新都市' },
];

const TYPE_OPTIONS: Array<{ id: MunicipalityTypeOption; label: string }> = [
  { id: 'auto', label: '自動判定' },
  { id: '市', label: '市' },
  { id: '町', label: '町' },
  { id: '村', label: '村' },
];

const SCALE_OPTIONS: Array<{ id: PopulationScaleOption; label: string }> = [
  { id: 'auto', label: '標準（AI判断）' },
  { id: 'under_city_threshold', label: '5万人未満の市' },
  { id: 'compact', label: '小規模' },
  { id: 'large', label: '大規模都市' },
];

export default function App() {
  const [nameInput, setNameInput] = useState('');
  const [municipalityType, setMunicipalityType] = useState<MunicipalityTypeOption>('auto');
  const [regionFlavor, setRegionFlavor] = useState<RegionFlavorOption>('auto');
  const [populationScale, setPopulationScale] = useState<PopulationScaleOption>('auto');
  const [customDetails, setCustomDetails] = useState('');

  const [current, setCurrent] = useState<MunicipalityProfile | null>(null);
  const [savedList, setSavedList] = useState<MunicipalityProfile[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [isLoading, setIsLoading] = useState(false);
  const [progressStep, setProgressStep] = useState(1);
  const [progressPercent, setProgressPercent] = useState(8);
  const [progressLabel, setProgressLabel] = useState('AIモデルへ接続しています...');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [cooldownInfo, setCooldownInfo] = useState<CooldownInfo | null>(() => {
    try {
      const raw = sessionStorage.getItem(COOLDOWN_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as CooldownInfo;
      if (parsed && typeof parsed.untilMs === 'number' && parsed.untilMs > Date.now()) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [mapFocus, setMapFocus] = useState<MapFocusItem | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const cooldownSeconds = cooldownInfo
    ? Math.max(0, Math.ceil((cooldownInfo.untilMs - nowMs) / 1000))
    : 0;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedList.slice(0, 20)));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedList]);

  useEffect(() => {
    if (!isLoading) {
      setElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isLoading]);

  useEffect(() => {
    if (!cooldownInfo) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(timer);
  }, [cooldownInfo]);

  const activateCooldown = (payload: any) => {
    const rawSec = Number(payload?.retryAfterSeconds);
    if (!Number.isFinite(rawSec) || rawSec <= 0) return;
    const status = Number(payload?.status) || 429;
    const serverConsecutive = Number(payload?.consecutiveRateLimits) || 1;
    const now = Date.now();
    const nextInfo: CooldownInfo = {
      untilMs: now + rawSec * 1000,
      initialSeconds: rawSec,
      status,
      consecutiveRateLimits: serverConsecutive,
      retryAfterSource: payload?.retryAfterSource === 'api' ? 'api' : 'backoff',
      quotaWindow:
        payload?.quotaWindow === 'day' || payload?.quotaWindow === 'minute'
          ? payload.quotaWindow
          : 'unknown',
      quotaDetail: typeof payload?.quotaDetail === 'string' ? payload.quotaDetail : undefined,
    };
    setNowMs(now);
    setCooldownInfo(nextInfo);
    try {
      sessionStorage.setItem(COOLDOWN_STORAGE_KEY, JSON.stringify(nextInfo));
    } catch {
      // Ignore storage quota errors
    }
  };

  const clearCooldown = () => {
    setCooldownInfo(null);
    try {
      sessionStorage.removeItem(COOLDOWN_STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  const setDefaultMapFocus = (profile: MunicipalityProfile) => {
    const firstSpot = profile.tourism.spots[0];
    const firstLine = profile.railways.lines[0];
    const firstMajorStation =
      firstLine?.stations.find((s) => s.isMajor) ?? firstLine?.stations[0];

    if (firstLine && firstMajorStation) {
      setMapFocus({
        kind: 'station',
        lineName: firstLine.name,
        lineColor: firstLine.color,
        station: firstMajorStation,
      });
    } else if (firstSpot) {
      setMapFocus({ kind: 'spot', spot: firstSpot });
    } else {
      setMapFocus(null);
    }
  };

  const handleCancelGeneration = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsLoading(false);
  };

  const generateMunicipality = async (targetName: string) => {
    const trimmed = targetName.trim();
    if (!trimmed || isLoading || cooldownSeconds > 0) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsLoading(true);
    setProgressStep(1);
    setProgressPercent(8);
    setProgressLabel('AIモデルへ接続し、自治体構成を開始しています...');
    setElapsedSec(0);
    setErrorMsg(null);
    clearCooldown();

    try {
      const res = await fetch('/api/municipality/generate-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmed,
          municipalityType,
          regionFlavor,
          populationScale,
          customDetails: customDetails.trim(),
        }),
        signal: controller.signal,
      });

      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('text/event-stream')) {
        const data = await res.json().catch(() => ({}));
        if (typeof data?.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0) {
          activateCooldown({ ...data, status: res.status });
        }
        throw new Error(data?.error || '市町村データの生成に失敗しました。');
      }

      if (!res.body) {
        throw new Error('ストリーミング応答を受信できませんでした。');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let completedMunicipality: MunicipalityProfile | null = null;

      const processRawEvent = (rawEvt: string) => {
        const trimmedEvt = rawEvt.trim();
        if (!trimmedEvt) return;
        const lines = trimmedEvt.split(/\r?\n/);
        let eventName = 'message';
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trim());
          }
        }
        if (dataLines.length === 0) return;
        let payload: any;
        try {
          payload = JSON.parse(dataLines.join('\n'));
        } catch {
          return;
        }

        if (eventName === 'progress') {
          if (typeof payload.step === 'number') {
            setProgressStep((prev) => Math.max(prev, payload.step));
          }
          if (typeof payload.percent === 'number') {
            setProgressPercent((prev) => Math.max(prev, payload.percent));
          }
          if (typeof payload.label === 'string') {
            setProgressLabel(payload.label);
          }
        } else if (eventName === 'complete') {
          completedMunicipality = payload.municipality as MunicipalityProfile;
        } else if (eventName === 'error') {
          if (typeof payload.retryAfterSeconds === 'number' && payload.retryAfterSeconds > 0) {
            activateCooldown(payload);
          }
          throw new Error(payload.error || '市町村データの生成に失敗しました。');
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          break;
        }
        buffer += decoder.decode(value, { stream: true });

        const rawEvents = buffer.split(/\r?\n\r?\n/);
        buffer = rawEvents.pop() ?? '';

        for (const rawEvt of rawEvents) {
          processRawEvent(rawEvt);
        }
      }

      if (buffer.trim()) {
        for (const rawEvt of buffer.split(/\r?\n\r?\n/)) {
          processRawEvent(rawEvt);
        }
      }

      if (!completedMunicipality) {
        throw new Error(
          '生成データの受信が途中で完了しませんでした（一時的な通信切断またはタイムアウト）。右の「再試行する」を押すか、少し時間を置いてもう一度お試しください。'
        );
      }

      clearCooldown();
      setCurrent(completedMunicipality);
      setDefaultMapFocus(completedMunicipality);
      setSavedList((prev) => [
        completedMunicipality!,
        ...prev.filter((item) => item.id !== completedMunicipality!.id),
      ]);
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setErrorMsg('生成を中止しました。');
      } else {
        setErrorMsg(err?.message || '通信エラーが発生しました。もう一度お試しください。');
      }
    } finally {
      abortControllerRef.current = null;
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void generateMunicipality(nameInput);
  };

  const handleSelectSample = (sample: string) => {
    setNameInput(sample);
    void generateMunicipality(sample);
  };

  const handleSelectSaved = (profile: MunicipalityProfile) => {
    setCurrent(profile);
    setDefaultMapFocus(profile);
    setErrorMsg(null);
  };

  const handleDeleteSaved = (id: string) => {
    setSavedList((prev) => prev.filter((item) => item.id !== id));
    if (current?.id === id) {
      setCurrent(null);
      setMapFocus(null);
    }
  };

  const handleFocusStationOnMap = (line: RailwayLine, station: RailwayStation) => {
    setMapFocus({
      kind: 'station',
      lineName: line.name,
      lineColor: line.color,
      station,
    });
    document.getElementById('map-section')?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleFocusSpotOnMap = (spot: TouristSpot) => {
    setMapFocus({ kind: 'spot', spot });
    document.getElementById('map-section')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FBF9F5] text-[#1C1917]">
      {/* Top Bar Contract: Zone 1 (Wordmark) — Zone 2 (4 single-line links) — Zone 3 (1 primary CTA) */}
      <header className="sticky top-0 z-40 bg-[#FBF9F5]/95 backdrop-blur-xs border-b border-[#D6D1C7]">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-serif text-lg font-bold tracking-tight text-[#1C1917] whitespace-nowrap shrink-0"
          >
            架空自治体要覧生成所
          </a>

          <nav
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#57534E]"
            aria-label="ページ内ナビゲーション"
          >
            <a
              href={current ? '#overview-section' : '#generator-panel'}
              className="hover:text-[#1C1917] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              基本要覧
            </a>
            <a
              href={current ? '#population-section' : '#generator-panel'}
              className="hover:text-[#1C1917] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              人口動態
            </a>
            <a
              href={current ? '#map-section' : '#generator-panel'}
              className="hover:text-[#1C1917] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              地図・鉄道
            </a>
            <a
              href={current ? '#history-section' : '#generator-panel'}
              className="hover:text-[#1C1917] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              歴史・名所
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setIsDrawerOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1E3A8A] rounded-md hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" aria-hidden="true" />
              <span>保存一覧 ({savedList.length})</span>
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero & Generator Workbench */}
        <section
          id="generator-panel"
          className="no-print border-b border-[#D6D1C7] bg-[#F5F1E8]/70"
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8 py-10 sm:py-14 space-y-8">
            <div className="max-w-3xl space-y-3">
              <div className="text-xs font-mono tracking-widest text-[#78716C]">
                MUNICIPAL ARCHIVE GENERATOR
              </div>
              <h1
                className="font-serif text-3xl sm:text-4xl lg:text-[42px] font-semibold leading-tight text-[#1C1917]"
                style={{ textWrap: 'balance' }}
              >
                名前を入力するだけで、ひとつの架空市町村を編纂する。
              </h1>
              <p className="text-sm sm:text-base leading-relaxed text-[#57534E]">
                お好きな地名や言葉を入力すると、AIが架空の日本の自治体として市町村章、人口統計と長期推移、地形・鉄道路線図、地域の特色、沿革年表、観光名所まで一貫した要覧データを自動生成します。
              </p>
            </div>

            {/* Primary Generation Form */}
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="flex-1">
                  <label htmlFor="municipality-name" className="sr-only">
                    市町村の名前
                  </label>
                  <input
                    ref={inputRef}
                    id="municipality-name"
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="市町村名を入力（例：蒼川、霧ヶ峰、星見野、新湊川...）"
                    maxLength={30}
                    disabled={isLoading}
                    className="w-full h-12 px-4 text-base bg-white border border-[#C7C0B3] rounded-md text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:border-[#1E3A8A] focus:ring-2 focus:ring-[#1E3A8A]/15 disabled:opacity-60"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isLoading || cooldownSeconds > 0 || !nameInput.trim()}
                  className="h-12 px-7 inline-flex items-center justify-center gap-2 text-sm font-medium text-white bg-[#1E3A8A] rounded-md hover:bg-[#1E40AF] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isLoading ? (
                    <>
                      <RotateCw className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>要覧を編纂中...</span>
                    </>
                  ) : cooldownSeconds > 0 ? (
                    <span className="font-mono tabular-nums">
                      待機中（あと {cooldownSeconds}秒）
                    </span>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" aria-hidden="true" />
                      <span>自治体を生成する</span>
                    </>
                  )}
                </button>
              </div>

              {/* Optional Segmented Selectors & Quick Samples */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-1">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                  {/* Type selector */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#78716C] shrink-0">種別:</span>
                    <div className="inline-flex p-0.5 bg-[#EAE5DA] rounded-md" role="group" aria-label="自治体種別">
                      {TYPE_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setMunicipalityType(opt.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                            municipalityType === opt.id
                              ? 'bg-white text-[#1C1917] shadow-xs'
                              : 'text-[#57534E] hover:text-[#1C1917]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Region Flavor selector */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#78716C] shrink-0">風土:</span>
                    <div className="inline-flex flex-wrap p-0.5 bg-[#EAE5DA] rounded-md" role="group" aria-label="地域の風土">
                      {FLAVOR_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setRegionFlavor(opt.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                            regionFlavor === opt.id
                              ? 'bg-white text-[#1C1917] shadow-xs'
                              : 'text-[#57534E] hover:text-[#1C1917]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Population Scale / City Threshold selector */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#78716C] shrink-0">規模:</span>
                    <div className="inline-flex flex-wrap p-0.5 bg-[#EAE5DA] rounded-md" role="group" aria-label="人口規模">
                      {SCALE_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setPopulationScale(opt.id);
                            if (opt.id === 'under_city_threshold') {
                              setMunicipalityType('市');
                            }
                          }}
                          className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                            populationScale === opt.id
                              ? 'bg-white text-[#1C1917] shadow-xs'
                              : 'text-[#57534E] hover:text-[#1C1917]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Quick sample names */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[#78716C] shrink-0">候補例:</span>
                  {SAMPLE_NAMES.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      disabled={isLoading || cooldownSeconds > 0}
                      onClick={() => handleSelectSample(sample)}
                      className="px-2.5 py-1 bg-white border border-[#D6D1C7] rounded text-[#44403C] hover:border-[#1E3A8A] hover:text-[#1E3A8A] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional Municipality Details Field */}
              <div className="pt-2 border-t border-[#E4DFD6] space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <label
                    htmlFor="municipality-details"
                    className="text-xs font-medium text-[#44403C]"
                  >
                    市町村の特徴・詳細設定（任意）
                    <span className="ml-2 font-normal text-[#78716C]">
                      ※空欄のままでも生成できます
                    </span>
                  </label>
                  <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-[#78716C]">
                    <span>{customDetails.length} / 400</span>
                    {customDetails.length > 0 && !isLoading && (
                      <button
                        type="button"
                        onClick={() => setCustomDetails('')}
                        className="font-sans text-[#57534E] hover:text-[#1C1917] underline underline-offset-2 cursor-pointer"
                      >
                        入力をクリア
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  id="municipality-details"
                  value={customDetails}
                  onChange={(e) => setCustomDetails(e.target.value)}
                  placeholder="例：北部に標高1,200m級の連山と温泉街があり、南の湾へ向けて一級河川が流れる。かつて炭鉱・林業で栄え、今はローカル私鉄と酒蔵・クラフトビールが人気のまち…"
                  rows={2}
                  maxLength={400}
                  disabled={isLoading}
                  className="w-full px-3.5 py-2.5 text-sm leading-relaxed bg-white border border-[#C7C0B3] rounded-md text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:border-[#1E3A8A] focus:ring-2 focus:ring-[#1E3A8A]/15 disabled:opacity-60 resize-y"
                />
              </div>
            </form>

            {/* Loading Progress Banner (Real SSE stream, never loops back) */}
            {isLoading && (
              <div
                className="border border-[#C7D2FE] bg-white rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                role="status"
                aria-live="polite"
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#1E3A8A]">
                    <span>STEP {progressStep} / 5 ({progressPercent}%)</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">経過 {formatDurationJa(elapsedSec)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#57534E] font-sans">
                      {progressPercent >= 25 && elapsedSec > 2
                        ? `完了目安: あと約 ${formatDurationJa(
                            Math.max(3, Math.round((elapsedSec / progressPercent) * (100 - progressPercent)))
                          )}`
                        : '通常 15〜35秒程度で完了します'}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-[#1C1917]">
                    {progressLabel}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="w-28 h-2 bg-[#E0E7FF] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#1E3A8A] transition-all duration-300"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelGeneration}
                    className="px-3 py-1.5 text-xs font-medium text-[#57534E] bg-[#FBF9F5] border border-[#D6D1C7] rounded hover:text-[#1C1917] hover:bg-[#EFECE5] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    中止
                  </button>
                </div>
              </div>
            )}

            {/* Error / Active Cooldown Banner */}
            {(errorMsg || cooldownSeconds > 0) && (
              <div
                className="border border-[#FCA5A5] bg-[#FEF2F2] rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-sm text-[#991B1B]"
                role="alert"
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="font-medium">
                      {cooldownInfo && (cooldownInfo.status === 429 || cooldownInfo.status === 503)
                        ? cooldownSeconds > 0
                          ? cooldownInfo.status === 429
                            ? `利用上限（レート制限）に達しています。あと ${cooldownSeconds} 秒（${formatDurationJa(cooldownSeconds)}）後に再実行できます。`
                            : `AIサーバーが一時的に混雑しています。あと ${cooldownSeconds} 秒後に再試行できます。`
                          : '待機時間が終了しました。右の「再試行する」から再実行できます。'
                        : errorMsg}
                    </span>
                  </div>
                  {cooldownInfo && (cooldownInfo.status === 429 || cooldownInfo.status === 503) && (
                    <div className="pl-6 space-y-1.5">
                      {cooldownSeconds > 0 && (
                        <>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-[#7F1D1D]">
                            <span>残り {cooldownSeconds}秒</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              再実行目安{' '}
                              {new Date(cooldownInfo.untilMs).toLocaleTimeString('ja-JP', {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })}
                            </span>
                            {cooldownInfo.quotaDetail && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-sans">{cooldownInfo.quotaDetail}</span>
                              </>
                            )}
                            {cooldownInfo.consecutiveRateLimits >= 2 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-sans">
                                  連続制限 {cooldownInfo.consecutiveRateLimits}回目（{formatDurationJa(cooldownInfo.initialSeconds)}待機）
                                </span>
                              </>
                            )}
                          </div>
                          <div className="w-full max-w-md h-1.5 bg-[#FECACA] rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#B91C1C] transition-all duration-300"
                              style={{
                                width: `${Math.max(
                                  3,
                                  Math.min(
                                    100,
                                    Math.round(
                                      ((cooldownInfo.initialSeconds - cooldownSeconds) /
                                        Math.max(1, cooldownInfo.initialSeconds)) *
                                        100
                                    )
                                  )
                                )}%`,
                              }}
                            />
                          </div>
                        </>
                      )}
                      {cooldownInfo.status === 429 && (
                        <p className="text-xs leading-relaxed text-[#7F1D1D]">
                          ※利用上限（429）はGemini API側の無料枠・共有上限による制約のため、アプリ側では解除できません。自動切替用の軽量モデルでも上限に達している場合は、時間をおくか、Settings &gt; Secrets で課金有効なAPIキーを設定すると上限が引き上げられます。
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  disabled={cooldownSeconds > 0 || !nameInput.trim()}
                  onClick={() => void generateMunicipality(nameInput)}
                  className="px-3.5 py-2 text-xs font-medium bg-white border border-[#FCA5A5] rounded hover:bg-[#FEE2E2] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap self-start sm:self-auto shrink-0 cursor-pointer font-mono tabular-nums"
                >
                  {cooldownSeconds > 0 ? `あと ${cooldownSeconds}秒 (${formatDurationJa(cooldownSeconds)})` : '再試行する'}
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Empty State (before first generation) vs Full Municipal Gazette */}
        {!current ? (
          <section className="max-w-6xl mx-auto px-5 sm:px-8 py-14 space-y-10">
            <div className="border-b border-[#D6D1C7] pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <div className="text-xs font-mono tracking-widest text-[#78716C]">
                  ARCHIVE SPECIFICATION
                </div>
                <h2 className="font-serif text-2xl font-semibold text-[#1C1917] mt-1">
                  自動編纂される7つの自治体要覧項目
                </h2>
              </div>
              <span className="text-xs text-[#78716C]">
                上の入力欄に名前を入れるか、候補例をクリックして開始してください
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[
                {
                  num: '01.',
                  title: '市町村章（SVG紋章）',
                  desc: '地名の漢字や自然地形をモチーフに、日本の伝統色と幾何学構成で描き起こした公式紋章と由来解説。SVGファイルとして保存できます。',
                },
                {
                  num: '02.',
                  title: '人口統計・基本データ',
                  desc: '推計人口、世帯数、総面積、人口密度、年齢3区分構成に加え、施行年月日、庁舎所在地、木・花・鳥・公式マスコットまで網羅します。',
                },
                {
                  num: '03.',
                  title: '人口の長期変遷グラフ',
                  desc: '1960年から2035年推計までの国勢調査推移を、団地造成や鉄道開通、産業転換など地域の歴史的背景と整合させて可視化します。',
                },
                {
                  num: '04.',
                  title: '地形図・市街地マップ',
                  desc: '海湾や河川、山岳の標高、市街地や港湾などの地区区分、主要道路網をインタラクティブな1000×700の地図上に配置します。',
                },
                {
                  num: '05.',
                  title: '鉄道路線網・駅名標',
                  desc: '市内を走るJR・私鉄・観光路線と各駅の乗降客数、乗換情報を生成し、日本の鉄道らしい駅名標プレビューと地図連動を行います。',
                },
                {
                  num: '06.',
                  title: '風土・産業・特産品 & 歴史・観光',
                  desc: '気候データと主要産業構成、郷土の名産品、地名の由来から現代までの年表、アクセス付きの観光名所ガイドを編纂します。',
                },
              ].map((card) => (
                <div
                  key={card.num}
                  className="border border-[#E4DFD6] bg-white rounded-lg p-6 space-y-2.5"
                >
                  <div className="font-mono text-xs font-semibold text-[#1E3A8A]">
                    {card.num}
                  </div>
                  <h3 className="font-serif text-lg font-semibold text-[#1C1917]">
                    {card.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-[#57534E]">
                    {card.desc}
                  </p>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <div className="max-w-6xl mx-auto px-5 sm:px-8 py-10 sm:py-14 space-y-16">
            {/* Municipal Masthead */}
            <section className="space-y-8">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-6 border-b border-[#D6D1C7]">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534E]">
                    <span className="font-mono">
                      自治体コード {current.identity.municipalityCode}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{current.identity.prefecture}</span>
                    <span aria-hidden="true">·</span>
                    <span>{current.identity.region}</span>
                  </div>

                  <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                    <h2 className="font-serif text-4xl sm:text-5xl font-bold tracking-tight text-[#1C1917]">
                      {current.identity.fullName}
                    </h2>
                    <span className="text-sm text-[#57534E]">
                      {current.identity.reading} /{' '}
                      <span className="font-mono">{current.identity.romaji}</span>
                    </span>
                  </div>

                  <p className="font-serif text-lg sm:text-xl italic text-[#44403C] pt-1">
                    「{current.identity.catchphrase}」
                  </p>
                </div>

                <div className="no-print flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1C1917] bg-white border border-[#D6D1C7] rounded-md hover:bg-[#F5F2EB] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>要覧を印刷</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                      setTimeout(() => inputRef.current?.focus(), 300);
                    }}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-[#1C1917] rounded-md hover:bg-[#292524] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    別の名前で生成
                  </button>
                </div>
              </div>

              {/* Full-width 4-Column KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                <div className="border border-[#E4DFD6] bg-white rounded-lg p-5">
                  <div className="text-xs text-[#78716C]">推計人口</div>
                  <div className="mt-1.5 flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-[#1C1917]">
                      {current.demographics.population.toLocaleString('ja-JP')}
                    </span>
                    <span className="text-xs text-[#57534E]">人</span>
                  </div>
                </div>

                <div className="border border-[#E4DFD6] bg-white rounded-lg p-5">
                  <div className="text-xs text-[#78716C]">世帯数</div>
                  <div className="mt-1.5 flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-[#1C1917]">
                      {current.demographics.households.toLocaleString('ja-JP')}
                    </span>
                    <span className="text-xs text-[#57534E]">世帯</span>
                  </div>
                </div>

                <div className="border border-[#E4DFD6] bg-white rounded-lg p-5">
                  <div className="text-xs text-[#78716C]">総面積</div>
                  <div className="mt-1.5 flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-[#1C1917]">
                      {current.demographics.areaKm2.toLocaleString('ja-JP', {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                    <span className="text-xs text-[#57534E]">km²</span>
                  </div>
                </div>

                <div className="border border-[#E4DFD6] bg-white rounded-lg p-5">
                  <div className="text-xs text-[#78716C]">人口密度</div>
                  <div className="mt-1.5 flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-[#1C1917]">
                      {current.demographics.densityPerKm2.toLocaleString('ja-JP')}
                    </span>
                    <span className="text-xs text-[#57534E]">人/km²</span>
                  </div>
                </div>
              </div>
            </section>

            {/* 01 · Emblem & Civic Profile */}
            <section id="overview-section" className="scroll-mt-24 space-y-8 print-break-inside-avoid">
              <div className="border-b border-[#D6D1C7] pb-4">
                <div className="text-xs font-mono tracking-widest text-[#78716C]">
                  01 · MUNICIPAL EMBLEM & CIVIC PROFILE
                </div>
                <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#1C1917] mt-1">
                  市町村章と行政基本要覧
                </h2>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                <div className="lg:col-span-5 border border-[#E4DFD6] bg-white rounded-lg p-6">
                  <h3 className="font-serif text-lg font-semibold text-[#1C1917] pb-4 border-b border-[#EFECE5] mb-5">
                    公式紋章（{current.identity.type}章）
                  </h3>
                  <EmblemViewer
                    emblem={current.emblem}
                    fullName={current.identity.fullName}
                    reading={current.identity.reading}
                  />
                </div>

                <div className="lg:col-span-7 border border-[#E4DFD6] bg-white rounded-lg p-6 space-y-6">
                  <div>
                    <h3 className="font-serif text-lg font-semibold text-[#1C1917] pb-3 border-b border-[#EFECE5]">
                      行政・庁舎データ
                    </h3>
                    <dl className="divide-y divide-[#EFECE5] text-sm">
                      <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-1">
                        <dt className="text-[#78716C]">自治体制施行日</dt>
                        <dd className="sm:col-span-2 text-[#1C1917] font-medium">
                          {current.identity.establishedDate}
                        </dd>
                      </div>
                      <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-1">
                        <dt className="text-[#78716C]">首長</dt>
                        <dd className="sm:col-span-2 text-[#1C1917] font-medium">
                          {current.identity.mayorName}
                        </dd>
                      </div>
                      <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-1">
                        <dt className="text-[#78716C]">庁舎所在地</dt>
                        <dd className="sm:col-span-2 text-[#1C1917]">
                          {current.identity.hallAddress}
                        </dd>
                      </div>
                      <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-1">
                        <dt className="text-[#78716C]">自治体の木</dt>
                        <dd className="sm:col-span-2 text-[#1C1917]">{current.symbols.tree}</dd>
                      </div>
                      <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-1">
                        <dt className="text-[#78716C]">自治体の花</dt>
                        <dd className="sm:col-span-2 text-[#1C1917]">{current.symbols.flower}</dd>
                      </div>
                      <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-1">
                        <dt className="text-[#78716C]">自治体の鳥</dt>
                        <dd className="sm:col-span-2 text-[#1C1917]">{current.symbols.bird}</dd>
                      </div>
                    </dl>
                  </div>

                  <div className="p-4 bg-[#FBF9F5] border border-[#E4DFD6] rounded-md space-y-1.5">
                    <div className="text-xs font-mono text-[#78716C]">
                      公式マスコットキャラクター
                    </div>
                    <div className="font-serif text-base font-semibold text-[#1C1917]">
                      {current.symbols.mascot.name}
                    </div>
                    <p className="text-sm text-[#44403C] leading-relaxed">
                      {current.symbols.mascot.description}
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* 02 · Population & Demographics */}
            <section id="population-section" className="scroll-mt-24 space-y-8 print-break-inside-avoid">
              <div className="border-b border-[#D6D1C7] pb-4">
                <div className="text-xs font-mono tracking-widest text-[#78716C]">
                  02 · DEMOGRAPHICS & POPULATION TRANSITION
                </div>
                <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#1C1917] mt-1">
                  人口の変遷と人口構造
                </h2>
              </div>

              <PopulationChart
                demographics={current.demographics}
                municipalityType={current.identity.type}
                primaryColor={current.emblem.primaryColor}
              />
            </section>

            {/* 03 · Characteristics, Climate, Industries & Specialties */}
            <section id="features-section" className="scroll-mt-24 space-y-8">
              <div className="border-b border-[#D6D1C7] pb-4">
                <div className="text-xs font-mono tracking-widest text-[#78716C]">
                  03 · REGIONAL PROFILE & INDUSTRIES
                </div>
                <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#1C1917] mt-1">
                  地域の特色・風土・主要産業
                </h2>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* Editorial Narrative */}
                <div className="lg:col-span-7 border border-[#E4DFD6] bg-white rounded-lg p-6 sm:p-8 space-y-6">
                  <div>
                    <h3 className="font-serif text-lg font-semibold text-[#1C1917] mb-3">
                      まちの特色と都市像
                    </h3>
                    <p className="text-sm sm:text-base leading-[1.85] text-[#292524] first-letter:text-4xl first-letter:font-serif first-letter:font-bold first-letter:float-left first-letter:mr-3 first-letter:mt-1 first-letter:text-[#1E3A8A]">
                      {current.characteristics.overview}
                    </p>
                  </div>

                  <div className="pt-5 border-t border-[#EFECE5] space-y-3">
                    <h4 className="font-serif text-base font-semibold text-[#1C1917]">
                      地形・気候の概況
                    </h4>
                    <p className="text-sm leading-relaxed text-[#44403C]">
                      {current.characteristics.geographyClimate}
                    </p>
                    <div className="grid grid-cols-3 gap-3 pt-2">
                      <div className="p-3 bg-[#FBF9F5] border border-[#EFECE5] rounded-md">
                        <div className="text-[11px] text-[#78716C]">気候区分</div>
                        <div className="text-xs sm:text-sm font-medium text-[#1C1917] mt-1">
                          {current.characteristics.climateMetrics.climateType}
                        </div>
                      </div>
                      <div className="p-3 bg-[#FBF9F5] border border-[#EFECE5] rounded-md">
                        <div className="text-[11px] text-[#78716C]">年平均気温</div>
                        <div className="font-mono text-sm sm:text-base font-semibold tabular-nums text-[#1C1917] mt-1">
                          {current.characteristics.climateMetrics.avgTempC.toFixed(1)} ℃
                        </div>
                      </div>
                      <div className="p-3 bg-[#FBF9F5] border border-[#EFECE5] rounded-md">
                        <div className="text-[11px] text-[#78716C]">年間降水量</div>
                        <div className="font-mono text-sm sm:text-base font-semibold tabular-nums text-[#1C1917] mt-1">
                          {current.characteristics.climateMetrics.annualRainfallMm.toLocaleString('ja-JP')} mm
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Industries & Specialties */}
                <div className="lg:col-span-5 space-y-6">
                  <div className="border border-[#E4DFD6] bg-white rounded-lg p-6 space-y-4">
                    <h3 className="font-serif text-lg font-semibold text-[#1C1917]">
                      産業構成
                    </h3>
                    <div className="space-y-4">
                      {current.characteristics.industries.map((ind, idx) => (
                        <div key={idx} className="space-y-1.5">
                          <div className="flex items-baseline justify-between text-sm">
                            <span className="font-medium text-[#1C1917]">{ind.name}</span>
                            <span className="font-mono text-xs tabular-nums text-[#1E3A8A] font-semibold">
                              {ind.sharePercent}%
                            </span>
                          </div>
                          <div className="w-full h-2 bg-[#EFECE5] rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.min(100, Math.max(4, ind.sharePercent))}%`,
                                backgroundColor: current.emblem.primaryColor,
                              }}
                            />
                          </div>
                          <p className="text-xs text-[#57534E] leading-relaxed">
                            {ind.description}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="border border-[#E4DFD6] bg-white rounded-lg p-6 space-y-4">
                    <h3 className="font-serif text-lg font-semibold text-[#1C1917]">
                      名産品・特産品
                    </h3>
                    <ul className="divide-y divide-[#EFECE5]">
                      {current.characteristics.specialties.map((sp, idx) => (
                        <li key={idx} className="py-3 first:pt-0 last:pb-0 space-y-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-serif font-semibold text-sm text-[#1C1917]">
                              {sp.name}
                            </span>
                            <span className="text-xs text-[#78716C] shrink-0">
                              {sp.category}
                            </span>
                          </div>
                          <p className="text-xs text-[#57534E] leading-relaxed">
                            {sp.description}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </section>

            {/* 04 · Interactive Map */}
            <section id="map-section" className="scroll-mt-24 space-y-8">
              <div className="border-b border-[#D6D1C7] pb-4">
                <div className="text-xs font-mono tracking-widest text-[#78716C]">
                  04 · TOPOGRAPHIC & TRANSIT CARTOGRAPHY
                </div>
                <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#1C1917] mt-1">
                  自治体全域図（等高線・住宅街区・隣町接続・鉄道）
                </h2>
              </div>

              <MunicipalMap
                profile={current}
                focusItem={mapFocus}
                onSelectFocus={setMapFocus}
              />

              {(current.mapData.neighbors?.length ?? 0) > 0 && (
                <div className="border border-[#E4DFD6] bg-white rounded-lg p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-[#EFECE5]">
                    <h3 className="font-serif text-base font-semibold text-[#1C1917]">
                      隣接自治体との広域接続
                    </h3>
                    <span className="text-xs text-[#78716C]">
                      クリックすると地図上の境界接続位置へフォーカスします
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {current.mapData.neighbors.map((nb, idx) => (
                      <button
                        key={`${nb.name}-${idx}`}
                        type="button"
                        onClick={() => setMapFocus({ kind: 'neighbor', neighbor: nb })}
                        className="text-left p-4 bg-[#FBF9F5] border border-[#E4DFD6] rounded-md hover:border-[#1E3A8A] transition-colors space-y-1.5 cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs text-[#78716C]">
                          <span>{nb.direction}境</span>
                          <span className="truncate">{nb.connectionType}</span>
                        </div>
                        <div className="font-serif text-base font-semibold text-[#1C1917]">
                          {nb.name}
                        </div>
                        <p className="text-xs text-[#57534E] leading-relaxed">
                          {nb.relationNote}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* 05 · Railway Network */}
            <section id="railway-section" className="scroll-mt-24 space-y-8">
              <div className="border-b border-[#D6D1C7] pb-4">
                <div className="text-xs font-mono tracking-widest text-[#78716C]">
                  05 · RAILWAYS & STATION DIRECTORY
                </div>
                <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#1C1917] mt-1">
                  鉄道路線網・主要駅案内
                </h2>
              </div>

              <RailwaySection
                railways={current.railways}
                onFocusStationOnMap={handleFocusStationOnMap}
              />
            </section>

            {/* 06 & 07 · History & Tourist Spots */}
            <HistoryAndTourism
              history={current.history}
              tourism={current.tourism}
              onFocusSpotOnMap={handleFocusSpotOnMap}
            />
          </div>
        )}
      </main>

      <footer className="no-print border-t border-[#D6D1C7] bg-[#F5F1E8]/60">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#78716C]">
          <span>架空自治体要覧生成所 — AIによる架空市町村アーカイブ</span>
          <span>生成された自治体・統計・路線・施設はすべて創作上の架空データです</span>
        </div>
      </footer>

      <SavedArchiveDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        items={savedList}
        currentId={current?.id ?? null}
        onSelect={handleSelectSaved}
        onDelete={handleDeleteSaved}
      />
    </div>
  );
}
