import { X, Trash2, Download } from 'lucide-react';
import type { MunicipalityProfile } from '../types/municipality';

interface SavedArchiveDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  items: MunicipalityProfile[];
  currentId: string | null;
  onSelect: (item: MunicipalityProfile) => void;
  onDelete: (id: string) => void;
}

export function SavedArchiveDrawer({
  isOpen,
  onClose,
  items,
  currentId,
  onSelect,
  onDelete,
}: SavedArchiveDrawerProps) {
  if (!isOpen) return null;

  const handleExportJson = (item: MunicipalityProfile) => {
    const blob = new Blob([JSON.stringify(item, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${item.identity.fullName}_自治体要覧.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="保存済み自治体アーカイブ"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#FBF9F5] border-l border-[#D6D1C7] h-full flex flex-col shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#D6D1C7] flex items-center justify-between bg-white">
          <div>
            <h2 className="font-serif text-lg font-semibold text-[#1C1917]">
              生成済み自治体アーカイブ
            </h2>
            <p className="text-xs text-[#78716C] mt-0.5">
              ブラウザに保存された架空市町村の一覧（{items.length}件）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-md text-[#57534E] hover:text-[#1C1917] hover:bg-[#F5F2EB] transition-colors cursor-pointer"
            aria-label="閉じる"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {items.length === 0 ? (
            <div className="p-8 text-center border border-dashed border-[#D6D1C7] rounded-lg text-sm text-[#78716C]">
              まだ保存された自治体はありません。名前を入力して新しい市町村を生成すると、ここに自動で記録されます。
            </div>
          ) : (
            items.map((item) => {
              const isCurrent = item.id === currentId;
              return (
                <div
                  key={item.id}
                  className={`border rounded-lg p-4 bg-white transition-colors ${
                    isCurrent ? 'border-[#1E3A8A]' : 'border-[#E4DFD6] hover:border-[#BDB6A8]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(item);
                        onClose();
                      }}
                      className="flex-1 text-left flex items-center gap-3.5 cursor-pointer min-w-0"
                    >
                      <div className="w-11 h-11 rounded border border-[#E4DFD6] bg-[#FAF8F4] flex items-center justify-center shrink-0 p-1.5">
                        <svg viewBox="0 0 200 200" className="w-full h-full">
                          {item.emblem.svgPaths.map((p, idx) => {
                            const color =
                              p.role === 'cutout'
                                ? '#FAF8F4'
                                : p.role === 'secondary'
                                  ? item.emblem.secondaryColor
                                  : item.emblem.primaryColor;
                            return p.fill ? (
                              <path key={idx} d={p.d} fill={color} fillRule="evenodd" />
                            ) : (
                              <path
                                key={idx}
                                d={p.d}
                                fill="none"
                                stroke={color}
                                strokeWidth={p.strokeWidth ?? 12}
                                strokeLinecap="round"
                              />
                            );
                          })}
                        </svg>
                      </div>
                      <div className="min-w-0">
                        <div className="font-serif text-base font-semibold text-[#1C1917] truncate">
                          {item.identity.fullName}
                        </div>
                        <div className="text-xs text-[#78716C] truncate mt-0.5">
                          {item.identity.prefecture} · 人口{' '}
                          <span className="font-mono tabular-nums">
                            {item.demographics.population.toLocaleString('ja-JP')}
                          </span>{' '}
                          人
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleExportJson(item)}
                        className="p-1.5 text-[#57534E] hover:text-[#1C1917] rounded hover:bg-[#F5F2EB] transition-colors cursor-pointer"
                        title="JSONをダウンロード"
                        aria-label={`${item.identity.fullName}のJSONをダウンロード`}
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(item.id)}
                        className="p-1.5 text-[#57534E] hover:text-[#9A3412] rounded hover:bg-[#F5F2EB] transition-colors cursor-pointer"
                        title="削除"
                        aria-label={`${item.identity.fullName}を削除`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
