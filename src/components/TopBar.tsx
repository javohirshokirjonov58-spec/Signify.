import React from 'react';
import { Video, VideoOff } from 'lucide-react';

export type AppTab = 'translate' | 'train' | 'dictionary' | 'architecture';

interface TopBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  webcamActive: boolean;
  onToggleWebcam: () => void;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string }> = [
  { id: 'translate', label: 'Jonli tarjima' },
  { id: 'train', label: 'O‘qitish va tahlil' },
  { id: 'dictionary', label: 'Lug‘at va iboralar' },
  { id: 'architecture', label: 'Quvur arxitekturasi' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  webcamActive,
  onToggleWebcam,
}) => {
  return (
    <header className="bg-white border-b border-slate-200">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('translate')}
          className="text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
        >
          Signify
        </button>

        {/* Zone 2: Concise single-line nav links */}
        <nav aria-label="Asosiy navigatsiya" className="hidden md:flex items-center gap-7">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded ${
                  isActive
                    ? 'text-blue-700'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[19px] h-0.5 bg-blue-700"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary CTA */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={onToggleWebcam}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600 ${
              webcamActive
                ? 'bg-rose-600 text-white hover:bg-rose-700'
                : 'bg-blue-700 text-white hover:bg-blue-800'
            }`}
          >
            {webcamActive ? (
              <>
                <VideoOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Kamerani to‘xtatish</span>
              </>
            ) : (
              <>
                <Video className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Kamerani yoqish</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Mobile navigation strip (non-sticky, compact) */}
      <nav
        aria-label="Mobil navigatsiya"
        className="md:hidden border-t border-slate-100 px-4 py-2 flex items-center gap-2 overflow-x-auto"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                isActive
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
};
