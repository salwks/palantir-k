'use client';

import { useState } from 'react';
import { useDisasterStore } from '@/stores/disasterStore';
import { useResourceStore } from '@/stores/resourceStore';
import {
  dispatchMultipleAmbulances,
  issueEvacuationOrder,
} from '@/lib/api';
import type { Area } from '@/lib/types';

const RISK_ORDER: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

function RiskDot({ risk }: { risk: string }) {
  const color =
    risk === 'CRITICAL' ? 'bg-red-500' :
    risk === 'HIGH' ? 'bg-orange-500' :
    risk === 'MEDIUM' ? 'bg-yellow-500' :
    'bg-green-500';
  return <span className={`inline-block w-2 h-2 rounded-full flex-shrink-0 ${color}`} />;
}

export default function CommandPanel() {
  const areas = useDisasterStore((s) => s.areas);
  const selectArea = useDisasterStore((s) => s.selectArea);
  const ambulances = useResourceStore((s) => s.ambulances);

  const [dispatchingArea, setDispatchingArea] = useState<string | null>(null);
  const [evacuatingArea, setEvacuatingArea] = useState<string | null>(null);
  const [resultMsg, setResultMsg] = useState<{ areaId: string; msg: string; ok: boolean } | null>(null);

  // Sort areas by risk severity, take top ones
  const criticalAreas = [...areas]
    .sort((a, b) => (RISK_ORDER[a.floodRisk] ?? 9) - (RISK_ORDER[b.floodRisk] ?? 9))
    .filter((a) => a.floodRisk === 'CRITICAL' || a.floodRisk === 'HIGH');

  const availableCount = ambulances.filter((a) => a.status === 'AVAILABLE').length;
  const dispatchedCount = ambulances.filter((a) => a.status === 'DISPATCHED' || a.status === 'EN_ROUTE').length;
  const onSceneCount = ambulances.filter((a) => a.status === 'ON_SCENE').length;

  async function handleQuickDispatch(area: Area) {
    setDispatchingArea(area.areaId);
    setResultMsg(null);
    try {
      const results = await dispatchMultipleAmbulances(
        area.areaId,
        1,
        `${area.name} 긴급 출동`,
      ) as any[];
      if (results.length > 0) {
        setResultMsg({ areaId: area.areaId, msg: `${results[0].callSign} 출동`, ok: true });
      } else {
        setResultMsg({ areaId: area.areaId, msg: '가용 구급차 없음', ok: false });
      }
    } catch {
      setResultMsg({ areaId: area.areaId, msg: '출동 실패', ok: false });
    } finally {
      setDispatchingArea(null);
    }
  }

  async function handleQuickEvacuate(area: Area) {
    setEvacuatingArea(area.areaId);
    setResultMsg(null);
    try {
      await issueEvacuationOrder(area.areaId);
      setResultMsg({ areaId: area.areaId, msg: '대피 명령 발령', ok: true });
    } catch {
      setResultMsg({ areaId: area.areaId, msg: '발령 실패', ok: false });
    } finally {
      setEvacuatingArea(null);
    }
  }

  return (
    <div className="p-3 space-y-3">
      <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider px-1">
        관제 명령
      </h3>

      {/* Operations summary */}
      <div className="grid grid-cols-3 gap-1.5">
        <div className="bg-green-500/10 border border-green-500/20 rounded-lg p-2 text-center">
          <p className="text-lg font-bold text-green-400">{availableCount}</p>
          <p className="text-xs text-gray-500">가용</p>
        </div>
        <div className="bg-orange-500/10 border border-orange-500/20 rounded-lg p-2 text-center">
          <p className="text-lg font-bold text-orange-400">{dispatchedCount}</p>
          <p className="text-xs text-gray-500">출동중</p>
        </div>
        <div className="bg-blue-500/10 border border-blue-500/20 rounded-lg p-2 text-center">
          <p className="text-lg font-bold text-blue-400">{onSceneCount}</p>
          <p className="text-xs text-gray-500">현장</p>
        </div>
      </div>

      {/* Critical areas with quick actions */}
      {criticalAreas.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs text-gray-500 px-1">위험 지역 ({criticalAreas.length})</p>
          <div className="space-y-1">
            {criticalAreas.slice(0, 6).map((area) => (
              <div
                key={area.areaId}
                className="bg-gray-800 rounded-lg px-2.5 py-2 flex items-center gap-2"
              >
                <RiskDot risk={area.floodRisk} />
                <button
                  onClick={() => selectArea(area)}
                  className="text-xs text-gray-200 font-medium truncate flex-1 min-w-0 text-left hover:text-white transition-colors"
                >
                  {area.name}
                </button>
                <span className="text-xs text-gray-500 tabular-nums flex-shrink-0">
                  {area.waterLevel}cm
                </span>

                {/* Quick dispatch */}
                <button
                  onClick={() => handleQuickDispatch(area)}
                  disabled={dispatchingArea === area.areaId || availableCount === 0}
                  className="flex-shrink-0 text-xs px-1.5 py-0.5 rounded bg-orange-600/80 hover:bg-orange-500 disabled:opacity-40 text-white font-medium transition-colors"
                  title="구급차 파견"
                >
                  {dispatchingArea === area.areaId ? '...' : '출동'}
                </button>

                {/* Quick evacuate */}
                <button
                  onClick={() => handleQuickEvacuate(area)}
                  disabled={evacuatingArea === area.areaId}
                  className="flex-shrink-0 text-xs px-1.5 py-0.5 rounded bg-red-700/80 hover:bg-red-600 disabled:opacity-40 text-white font-medium transition-colors"
                  title="대피 명령"
                >
                  {evacuatingArea === area.areaId ? '...' : '대피'}
                </button>

                {/* Result message for this area */}
                {resultMsg?.areaId === area.areaId && (
                  <span className={`text-xs flex-shrink-0 ${resultMsg.ok ? 'text-green-400' : 'text-red-400'}`}>
                    {resultMsg.msg}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {criticalAreas.length === 0 && (
        <div className="bg-green-500/5 border border-green-500/20 rounded-lg p-3 text-center">
          <p className="text-xs text-green-400 font-medium">위험 지역 없음</p>
          <p className="text-xs text-gray-500 mt-0.5">모든 구역 안전 상태</p>
        </div>
      )}
    </div>
  );
}
