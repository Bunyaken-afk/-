import { useState } from 'react';
import { Download } from 'lucide-react';
import type { MunicipalityProfile } from '../types/municipality';

interface EmblemViewerProps {
  emblem: MunicipalityProfile['emblem'];
  fullName: string;
  reading: string;
}

type FinishMode = 'paper' | 'flag' | 'seal';

export function EmblemViewer({ emblem, fullName, reading }: EmblemViewerProps) {
  const [finish, setFinish] = useState<FinishMode>('paper');

  const getColors = () => {
    if (finish === 'flag') {
      return {
        bg: emblem.primaryColor,
        primary: '#FFFFFF',
        secondary: '#FDE68A',
        cutout: emblem.primaryColor,
        border: 'border-transparent',
        captionColor: 'text-white/80',
      };
    }
    if (finish === 'seal') {
      return {
        bg: '#FBF6EE',
        primary: '#9A3412',
        secondary: '#9A3412',
        cutout: '#FBF6EE',
        border: 'border-[#E4D9C8]',
        captionColor: 'text-[#78716C]',
      };
    }
    return {
      bg: '#FFFFFF',
      primary: emblem.primaryColor,
      secondary: emblem.secondaryColor,
      cutout: '#FFFFFF',
      border: 'border-[#E4DFD6]',
      captionColor: 'text-[#78716C]',
    };
  };

  const palette = getColors();

  const handleDownloadSvg = () => {
    const pathsMarkup = emblem.svgPaths
      .map((p) => {
        const strokeOrFillColor =
          p.role === 'cutout'
            ? palette.cutout
            : p.role === 'secondary'
              ? palette.secondary
              : palette.primary;

        if (p.fill) {
          return `<path d="${p.d}" fill="${strokeOrFillColor}" fill-rule="evenodd" />`;
        }
        return `<path d="${p.d}" fill="none" stroke="${strokeOrFillColor}" stroke-width="${p.strokeWidth ?? 12}" stroke-linecap="round" stroke-linejoin="round" />`;
      })
      .join('\n  ');

    const svgDoc = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="400" height="400">
  <rect width="200" height="200" fill="${palette.bg}" />
  ${pathsMarkup}
</svg>`;

    const blob = new Blob([svgDoc], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${fullName}_市町村章.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-[#EFECE5] rounded-md" role="group" aria-label="紋章表示切替">
          {(
            [
              { id: 'paper', label: '公式白地' },
              { id: 'flag', label: '自治体旗' },
              { id: 'seal', label: '朱印風' },
            ] as const
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setFinish(mode.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                finish === mode.id
                  ? 'bg-white text-[#1C1917] shadow-xs'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleDownloadSvg}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1C1917] border border-[#D6D1C7] bg-white rounded-md hover:bg-[#F5F2EB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>SVG保存</span>
        </button>
      </div>

      <div
        className={`relative aspect-square w-full max-w-[280px] mx-auto rounded-lg border ${palette.border} flex items-center justify-center p-8 transition-colors duration-200`}
        style={{ backgroundColor: palette.bg }}
      >
        <svg
          viewBox="0 0 200 200"
          className="w-full h-full max-w-[200px] max-h-[200px]"
          role="img"
          aria-label={`${fullName}（${reading}）の市町村章`}
        >
          {emblem.svgPaths.map((p, index) => {
            const color =
              p.role === 'cutout'
                ? palette.cutout
                : p.role === 'secondary'
                  ? palette.secondary
                  : palette.primary;

            return p.fill ? (
              <path key={index} d={p.d} fill={color} fillRule="evenodd" />
            ) : (
              <path
                key={index}
                d={p.d}
                fill="none"
                stroke={color}
                strokeWidth={p.strokeWidth ?? 12}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          })}
        </svg>

        <span
          className={`absolute bottom-3 right-3.5 text-[11px] font-mono tracking-wider ${palette.captionColor}`}
        >
          CREST · {fullName}
        </span>
      </div>

      <div className="space-y-3 pt-1">
        <div className="flex items-center gap-4 text-xs text-[#57534E]">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-3 h-3 rounded-xs border border-black/10 inline-block"
              style={{ backgroundColor: emblem.primaryColor }}
            />
            <span className="font-mono tabular-nums">{emblem.primaryColor}</span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-3 h-3 rounded-xs border border-black/10 inline-block"
              style={{ backgroundColor: emblem.secondaryColor }}
            />
            <span className="font-mono tabular-nums">{emblem.secondaryColor}</span>
          </span>
        </div>
        <p className="text-sm leading-relaxed text-[#44403C]">
          {emblem.concept}
        </p>
      </div>
    </div>
  );
}
