'use client';

import { useResourceStore } from '@/stores/resourceStore';
import { useUIStore } from '@/stores/uiStore';

type ResourceLayerKey = 'shelters' | 'hospitals' | 'fireStations' | 'ambulances' | 'cameras';

interface StatCardProps {
  label: string;
  primary: string;
  secondary?: string;
  color: string;
  icon: string;
  layerKey: ResourceLayerKey;
  visible: boolean;
  onToggle: () => void;
}

function StatCard({ label, primary, secondary, color, icon, visible, onToggle }: StatCardProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`bg-gray-800 rounded-lg p-3 flex items-start gap-3 w-full text-left transition-opacity ${
        visible ? 'opacity-100' : 'opacity-40'
      }`}
    >
      <div
        className="w-9 h-9 rounded-md flex items-center justify-center text-lg flex-shrink-0"
        style={{ backgroundColor: color + '33', color }}
      >
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-gray-400 font-medium uppercase tracking-wide truncate">
          {label}
        </p>
        <p className="text-xl font-bold text-white leading-tight">{primary}</p>
        {secondary && (
          <p className="text-xs text-gray-400 mt-0.5">{secondary}</p>
        )}
      </div>
      <div
        className={`w-2 h-2 rounded-full flex-shrink-0 mt-1.5 transition-colors ${
          visible ? 'bg-green-400' : 'bg-gray-600'
        }`}
      />
    </button>
  );
}

export default function ResourceStatus() {
  const overview = useResourceStore((s) => s.overview);
  const loading = useResourceStore((s) => s.loading);
  const layers = useUIStore((s) => s.layers);
  const toggleLayer = useUIStore((s) => s.toggleLayer);

  if (loading && !overview) {
    return (
      <div className="p-4">
        <p className="text-gray-500 text-sm text-center">자원 현황 로딩중...</p>
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="p-4">
        <p className="text-gray-500 text-sm text-center">자원 데이터 없음</p>
      </div>
    );
  }

  const shelterPct =
    overview.total_shelters > 0
      ? Math.round((overview.active_shelters / overview.total_shelters) * 100)
      : 0;

  const ambulancePct =
    overview.total_ambulances > 0
      ? Math.round(
          (overview.available_ambulances / overview.total_ambulances) * 100,
        )
      : 0;

  return (
    <div className="p-3 space-y-2">
      <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider px-1">
        자원 현황
        <span className="text-[10px] text-gray-600 font-normal ml-1.5 normal-case">클릭하여 표시/숨김</span>
      </h3>

      <div className="grid grid-cols-2 gap-2">
        <StatCard
          label="대피소"
          primary={`${overview.active_shelters}/${overview.total_shelters}`}
          secondary={`운영중 ${shelterPct}%`}
          color="#22c55e"
          icon="🏠"
          layerKey="shelters"
          visible={layers.shelters}
          onToggle={() => toggleLayer('shelters')}
        />
        <StatCard
          label="병원"
          primary={String(overview.total_hospitals)}
          secondary={`가용 병상 ${overview.available_beds}개`}
          color="#3b82f6"
          icon="🏥"
          layerKey="hospitals"
          visible={layers.hospitals}
          onToggle={() => toggleLayer('hospitals')}
        />
        <StatCard
          label="소방서"
          primary={String(overview.total_fire_stations)}
          secondary="운영중"
          color="#ef4444"
          icon="🚒"
          layerKey="fireStations"
          visible={layers.fireStations}
          onToggle={() => toggleLayer('fireStations')}
        />
        <StatCard
          label="구급차"
          primary={`${overview.available_ambulances}/${overview.total_ambulances}`}
          secondary={`가용 ${ambulancePct}%`}
          color="#f97316"
          icon="🚑"
          layerKey="ambulances"
          visible={layers.ambulances}
          onToggle={() => toggleLayer('ambulances')}
        />
        <StatCard
          label="CCTV"
          primary={`${overview.online_cameras}/${overview.total_cameras}`}
          secondary={`온라인 ${overview.total_cameras > 0 ? Math.round((overview.online_cameras / overview.total_cameras) * 100) : 0}%`}
          color="#06b6d4"
          icon="📹"
          layerKey="cameras"
          visible={layers.cameras}
          onToggle={() => toggleLayer('cameras')}
        />
      </div>
    </div>
  );
}
