'use client';

import { useUIStore } from '@/stores/uiStore';

type LayerKey = 'floodHeatmap' | 'affectedAreas' | 'evacuationPaths';

interface LayerConfig {
  key: LayerKey;
  label: string;
  description: string;
  color: string;
  icon: string;
}

const LAYER_CONFIGS: LayerConfig[] = [
  {
    key: 'floodHeatmap',
    label: '홍수 히트맵',
    description: '수위 기반 열지도',
    color: '#3b82f6',
    icon: '🌊',
  },
  {
    key: 'affectedAreas',
    label: '영향 지역',
    description: '홍수위험 구역 표시',
    color: '#f97316',
    icon: '🗺️',
  },
  {
    key: 'evacuationPaths',
    label: '대피 경로',
    description: '구역별 대피소·병원 경로',
    color: '#a855f7',
    icon: '🛣️',
  },
];

interface ToggleSwitchProps {
  checked: boolean;
  onChange: () => void;
  color: string;
  disabled?: boolean;
}

function ToggleSwitch({ checked, onChange, color, disabled }: ToggleSwitchProps) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={disabled ? undefined : onChange}
      disabled={disabled}
      className={`relative inline-flex w-10 h-5 rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-900 ${
        disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
      }`}
      style={{
        backgroundColor: checked ? color : '#374151',
      }}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow-sm transition-transform duration-200 ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export default function FilterPanel() {
  const layers = useUIStore((s) => s.layers);
  const toggleLayer = useUIStore((s) => s.toggleLayer);

  return (
    <div className="p-3 space-y-1">
      <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider px-1 mb-2">
        레이어 필터
      </h3>

      {LAYER_CONFIGS.map((cfg) => {
        return (
          <div
            key={cfg.key}
            className="flex items-center justify-between p-2 rounded-lg transition-colors hover:bg-gray-800 cursor-pointer"
            onClick={() => toggleLayer(cfg.key)}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-base flex-shrink-0">{cfg.icon}</span>
              <div className="min-w-0">
                <p className="text-sm text-gray-200 font-medium leading-tight">
                  {cfg.label}
                </p>
                <p className="text-xs text-gray-500 truncate">{cfg.description}</p>
              </div>
            </div>
            <div className="flex-shrink-0 ml-3" onClick={(e) => e.stopPropagation()}>
              <ToggleSwitch
                checked={layers[cfg.key]}
                onChange={() => toggleLayer(cfg.key)}
                color={cfg.color}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
