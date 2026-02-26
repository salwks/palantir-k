'use client';

import { useEffect, useState } from 'react';
import { useDisasterStore } from '@/stores/disasterStore';
import { useUIStore } from '@/stores/uiStore';
import {
  fetchAreaResources,
  fetchEvacuationRoutes,
  fetchAmbulances,
  dispatchAmbulance,
  issueEvacuationOrder,
  updateShelterStatus,
  dispatchMultipleAmbulances,
} from '@/lib/api';
import type { AreaResources, EvacuationRoute, Ambulance, CCTVCamera } from '@/lib/types';

// ── Risk badge ────────────────────────────────────────────────────────────────

const RISK_CONFIG = {
  CRITICAL: { label: '긴급', bg: 'bg-red-500/20', text: 'text-red-400', border: 'border-red-500/40', bar: 'bg-red-500', accentColor: '#ef4444' },
  HIGH:     { label: '높음',  bg: 'bg-orange-500/20', text: 'text-orange-400', border: 'border-orange-500/40', bar: 'bg-orange-500', accentColor: '#f97316' },
  MEDIUM:   { label: '보통', bg: 'bg-yellow-500/20', text: 'text-yellow-400', border: 'border-yellow-500/40', bar: 'bg-yellow-500', accentColor: '#eab308' },
  LOW:      { label: '낮음',  bg: 'bg-green-500/20', text: 'text-green-400', border: 'border-green-500/40', bar: 'bg-green-500', accentColor: '#22c55e' },
} as const;

function RiskBadge({ risk }: { risk: keyof typeof RISK_CONFIG }) {
  const cfg = RISK_CONFIG[risk] ?? RISK_CONFIG.LOW;
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border ${cfg.bg} ${cfg.text} ${cfg.border}`}
    >
      {cfg.label}
    </span>
  );
}

// ── Water level bar ───────────────────────────────────────────────────────────

function WaterLevelBar({ level, risk }: { level: number; risk: keyof typeof RISK_CONFIG }) {
  const MAX_LEVEL = 300; // cm — visual ceiling
  const pct = Math.min(100, Math.round((level / MAX_LEVEL) * 100));
  const cfg = RISK_CONFIG[risk] ?? RISK_CONFIG.LOW;

  return (
    <div className="space-y-1.5">
      <div className="flex items-end justify-between">
        <span className="text-4xl font-bold text-white tabular-nums leading-none">{level}</span>
        <span className="text-sm text-gray-400 mb-1">cm</span>
      </div>
      <div className="h-2 w-full bg-gray-700 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${cfg.bar}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="text-xs text-gray-500">최대 표시 수위 {MAX_LEVEL}cm 기준 {pct}%</p>
    </div>
  );
}

// ── Stat card ─────────────────────────────────────────────────────────────────

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-gray-700/50 rounded-lg p-2.5 text-center">
      <p className="text-xs text-gray-400 mb-1">{label}</p>
      <p className="text-lg font-bold text-white leading-tight">{value}</p>
      {sub && <p className="text-xs text-gray-500 mt-0.5">{sub}</p>}
    </div>
  );
}

// ── Ambulance status badge ────────────────────────────────────────────────────

const AMBULANCE_STATUS_LABELS: Record<Ambulance['status'], string> = {
  AVAILABLE:  '가용',
  DISPATCHED: '출동중',
  EN_ROUTE:   '이동중',
  ON_SCENE:   '현장',
  RETURNING:  '복귀중',
};

const AMBULANCE_STATUS_COLORS: Record<Ambulance['status'], string> = {
  AVAILABLE:  'text-green-400',
  DISPATCHED: 'text-yellow-400',
  EN_ROUTE:   'text-blue-400',
  ON_SCENE:   'text-orange-400',
  RETURNING:  'text-gray-400',
};

// ── Route status badge ────────────────────────────────────────────────────────

const ROUTE_STATUS_CONFIG = {
  OPEN:    { label: '개방', color: 'bg-green-500/20 text-green-400 border-green-500/40' },
  FLOODED: { label: '침수', color: 'bg-red-500/20 text-red-400 border-red-500/40' },
  BLOCKED: { label: '차단', color: 'bg-gray-500/20 text-gray-400 border-gray-500/40' },
} as const;

function RouteStatusBadge({ status }: { status: keyof typeof ROUTE_STATUS_CONFIG }) {
  const cfg = ROUTE_STATUS_CONFIG[status] ?? ROUTE_STATUS_CONFIG.BLOCKED;
  return (
    <span className={`text-xs px-1.5 py-0.5 rounded border font-medium ${cfg.color}`}>
      {cfg.label}
    </span>
  );
}

// ── Section header with count badge ──────────────────────────────────────────

function SectionHeader({ icon, title, count }: { icon: string; title: string; count: number }) {
  return (
    <div className="flex items-center gap-2 mb-2">
      <span className="text-sm">{icon}</span>
      <span className="text-xs font-semibold text-gray-300">{title}</span>
      <span className="ml-auto bg-gray-700 text-gray-400 text-xs rounded-full px-1.5 py-0.5 font-mono">
        {count}
      </span>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function AreaDetailPanel() {
  const selectedArea = useDisasterStore((s) => s.selectedArea);
  const selectArea = useDisasterStore((s) => s.selectArea);
  const openAIPanelWithQuery = useUIStore((s) => s.openAIPanelWithQuery);
  const selectCamera = useUIStore((s) => s.selectCamera);

  const [resources, setResources] = useState<AreaResources | null>(null);
  const [routes, setRoutes] = useState<EvacuationRoute[]>([]);
  const [loadingResources, setLoadingResources] = useState(false);
  const [loadingRoutes, setLoadingRoutes] = useState(false);
  const [dispatchLoading, setDispatchLoading] = useState(false);
  const [dispatchMsg, setDispatchMsg] = useState<string | null>(null);
  const [evacuateLoading, setEvacuateLoading] = useState(false);
  const [evacuateConfirm, setEvacuateConfirm] = useState(false);
  const [evacuateMsg, setEvacuateMsg] = useState<string | null>(null);
  const [shelterLoading, setShelterLoading] = useState<string | null>(null);
  const [multiCount, setMultiCount] = useState(1);
  const [multiLoading, setMultiLoading] = useState(false);
  const [multiMsg, setMultiMsg] = useState<string | null>(null);

  // Intentionally depends on areaId only — we don't want to re-fetch every time
  // the area's waterLevel or floodRisk updates in the store.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!selectedArea) return;

    let cancelled = false;

    setResources(null);
    setRoutes([]);
    setDispatchMsg(null);
    setEvacuateConfirm(false);
    setEvacuateMsg(null);
    setMultiMsg(null);

    setLoadingResources(true);
    fetchAreaResources(selectedArea.areaId)
      .then((r) => { if (!cancelled) setResources(r); })
      .catch((err) => console.error('[AreaDetailPanel] fetchAreaResources:', err))
      .finally(() => { if (!cancelled) setLoadingResources(false); });

    setLoadingRoutes(true);
    fetchEvacuationRoutes(selectedArea.areaId)
      .then((r) => { if (!cancelled) setRoutes(r); })
      .catch((err) => console.error('[AreaDetailPanel] fetchEvacuationRoutes:', err))
      .finally(() => { if (!cancelled) setLoadingRoutes(false); });

    return () => { cancelled = true; };
  }, [selectedArea?.areaId]);

  if (!selectedArea) return null;

  const riskCfg = RISK_CONFIG[selectedArea.floodRisk] ?? RISK_CONFIG.LOW;

  async function handleDispatchAmbulance() {
    if (!selectedArea || dispatchLoading) return;
    setDispatchLoading(true);
    setDispatchMsg(null);
    try {
      // Find an available ambulance
      const ambulances = await fetchAmbulances('AVAILABLE');
      if (!ambulances.length) {
        setDispatchMsg('가용 구급차가 없습니다.');
        return;
      }
      const target = ambulances[0];
      await dispatchAmbulance(
        target.ambulanceId,
        selectedArea.areaId,
        `${selectedArea.name} 홍수 대응 출동`,
      );
      setDispatchMsg(`구급차 ${target.callSign} 출동 완료`);
    } catch (err) {
      console.error('[AreaDetailPanel] dispatchAmbulance:', err);
      setDispatchMsg('출동 요청 실패');
    } finally {
      setDispatchLoading(false);
    }
  }

  function handleRequestAIAnalysis() {
    if (!selectedArea) return;
    openAIPanelWithQuery(`${selectedArea.name}의 현재 상황과 가용 자원을 분석해주세요`);
  }

  async function handleEvacuate() {
    if (!selectedArea || evacuateLoading) return;
    setEvacuateLoading(true);
    setEvacuateMsg(null);
    try {
      await issueEvacuationOrder(selectedArea.areaId);
      setEvacuateMsg('대피 명령 발령 완료');
      setEvacuateConfirm(false);
    } catch (err) {
      console.error('[AreaDetailPanel] evacuate:', err);
      setEvacuateMsg('대피 명령 발령 실패');
    } finally {
      setEvacuateLoading(false);
    }
  }

  async function handleShelterToggle(shelterId: string, currentStatus: string) {
    if (shelterLoading) return;
    const newStatus = currentStatus === 'OPEN' ? 'CLOSED' : 'OPEN';
    setShelterLoading(shelterId);
    try {
      await updateShelterStatus(shelterId, newStatus);
      // Optimistic update
      if (resources) {
        setResources({
          ...resources,
          shelters: resources.shelters.map((s) =>
            s.shelterId === shelterId ? { ...s, status: newStatus as any } : s,
          ),
        });
      }
    } catch (err) {
      console.error('[AreaDetailPanel] shelter toggle:', err);
    } finally {
      setShelterLoading(null);
    }
  }

  async function handleMultiDispatch() {
    if (!selectedArea || multiLoading) return;
    setMultiLoading(true);
    setMultiMsg(null);
    try {
      const results = await dispatchMultipleAmbulances(
        selectedArea.areaId,
        multiCount,
        `${selectedArea.name} 홍수 대응 다중 출동`,
      ) as any[];
      setMultiMsg(`구급차 ${results.length}대 출동 완료`);
    } catch (err) {
      console.error('[AreaDetailPanel] multiDispatch:', err);
      setMultiMsg('다중 출동 요청 실패');
    } finally {
      setMultiLoading(false);
    }
  }

  const hasEvacuationOrder = selectedArea.evacuationStatus === 'ORDERED' || selectedArea.evacuationStatus === 'IN_PROGRESS';

  return (
    <div className="flex flex-col h-full">
      {/* ── Header ── */}
      <div
        className="px-4 py-3 border-b border-gray-700 flex-shrink-0 border-l-4"
        style={{ borderLeftColor: riskCfg.accentColor }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-white truncate">{selectedArea.name}</h2>
              <RiskBadge risk={selectedArea.floodRisk} />
            </div>
            <p className="text-xs text-gray-500 mt-0.5">지역 상세 정보</p>
          </div>
          <button
            onClick={() => selectArea(null)}
            className="flex-shrink-0 text-gray-500 hover:text-gray-200 transition-colors text-xl leading-none mt-0.5"
            aria-label="닫기"
          >
            ✕
          </button>
        </div>
      </div>

      {/* ── Scrollable body ── */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">

        {/* Water Level */}
        <section>
          <div className="flex items-center gap-2 mb-2">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">수위</p>
            {selectedArea.waterLevelStation ? (
              <span className="text-xs bg-blue-500/20 text-blue-400 border border-blue-500/30 px-1.5 py-0.5 rounded font-medium">
                LIVE
              </span>
            ) : (
              <span className="text-xs bg-gray-500/20 text-gray-500 border border-gray-500/30 px-1.5 py-0.5 rounded font-medium">
                SIM
              </span>
            )}
          </div>
          <div className={`rounded-lg p-3 border ${riskCfg.bg} ${riskCfg.border}`}>
            <WaterLevelBar level={selectedArea.waterLevel} risk={selectedArea.floodRisk} />
            {selectedArea.waterLevelStation && (
              <div className="mt-2 pt-2 border-t border-white/10 space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-400">관측소</span>
                  <span className="text-gray-200 font-medium">
                    {selectedArea.waterLevelStation} ({selectedArea.waterLevelRiver})
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-400">EL 수위</span>
                  <span className="text-gray-200 font-mono">{selectedArea.realWaterLevel?.toFixed(2)}m</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-400">제방고</span>
                  <span className="text-gray-200 font-mono">{selectedArea.embankmentHeight?.toFixed(2)}m</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-400">위험도</span>
                  <span className={`font-mono font-semibold ${
                    (selectedArea.dangerPercent ?? 0) >= 70 ? 'text-red-400' :
                    (selectedArea.dangerPercent ?? 0) >= 40 ? 'text-orange-400' :
                    'text-green-400'
                  }`}>
                    {selectedArea.dangerPercent?.toFixed(1)}%
                  </span>
                </div>
                {selectedArea.waterLevelMeasuredAt && (
                  <p className="text-xs text-gray-600 text-right">
                    {selectedArea.waterLevelMeasuredAt}
                  </p>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Stats Grid */}
        <section>
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">지역 현황</p>
          <div className="grid grid-cols-3 gap-2">
            <StatCard
              label="인구"
              value={selectedArea.population.toLocaleString('ko-KR')}
              sub="명"
            />
            <StatCard
              label="수위"
              value={`${selectedArea.waterLevel}`}
              sub="cm"
            />
            <StatCard
              label="위험도"
              value={RISK_CONFIG[selectedArea.floodRisk]?.label ?? selectedArea.floodRisk}
            />
          </div>
        </section>

        {/* Nearby Resources */}
        <section>
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">인근 자원</p>

          {loadingResources ? (
            <div className="flex justify-center py-4">
              <div className="w-5 h-5 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
            </div>
          ) : resources ? (
            <div className="space-y-3">
              {/* Shelters */}
              <div className="bg-gray-800 rounded-lg p-3">
                <SectionHeader icon="🏠" title="대피소" count={resources.shelters.length} />
                {resources.shelters.length === 0 ? (
                  <p className="text-xs text-gray-600 text-center py-1">인근 대피소 없음</p>
                ) : (
                  <ul className="space-y-1.5">
                    {resources.shelters.map((s) => {
                      const occupancyPct = s.capacity > 0 ? Math.round((s.currentOccupancy / s.capacity) * 100) : 0;
                      return (
                        <li key={s.shelterId} className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-gray-300 truncate flex-1 min-w-0">{s.name}</span>
                          <span className="text-gray-400 flex-shrink-0 tabular-nums">
                            {s.currentOccupancy}/{s.capacity}명
                          </span>
                          <span
                            className={`flex-shrink-0 text-xs font-medium ${
                              occupancyPct >= 90 ? 'text-red-400' : occupancyPct >= 70 ? 'text-yellow-400' : 'text-green-400'
                            }`}
                          >
                            {occupancyPct}%
                          </span>
                          <button
                            onClick={() => handleShelterToggle(s.shelterId, s.status)}
                            disabled={shelterLoading === s.shelterId}
                            className={`flex-shrink-0 text-xs px-1.5 py-0.5 rounded border font-medium transition-colors ${
                              s.status === 'OPEN'
                                ? 'bg-green-500/20 text-green-400 border-green-500/40 hover:bg-green-500/30'
                                : 'bg-gray-500/20 text-gray-400 border-gray-500/40 hover:bg-gray-500/30'
                            }`}
                          >
                            {shelterLoading === s.shelterId ? '...' : s.status === 'OPEN' ? '운영중' : '폐쇄'}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Hospitals */}
              <div className="bg-gray-800 rounded-lg p-3">
                <SectionHeader icon="🏥" title="병원" count={resources.hospitals.length} />
                {resources.hospitals.length === 0 ? (
                  <p className="text-xs text-gray-600 text-center py-1">인근 병원 없음</p>
                ) : (
                  <ul className="space-y-1.5">
                    {resources.hospitals.map((h) => (
                      <li key={h.hospitalId} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-gray-300 truncate flex-1 min-w-0">{h.name}</span>
                        <span className="text-blue-400 flex-shrink-0 tabular-nums">
                          가용 {h.availableBeds}병상
                        </span>
                        {h.hasEmergencyRoom && (
                          <span className="flex-shrink-0 text-xs bg-red-500/20 text-red-400 border border-red-500/40 px-1 rounded">
                            응급
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Fire Stations */}
              <div className="bg-gray-800 rounded-lg p-3">
                <SectionHeader icon="🚒" title="소방서" count={resources.fire_stations.length} />
                {resources.fire_stations.length === 0 ? (
                  <p className="text-xs text-gray-600 text-center py-1">인근 소방서 없음</p>
                ) : (
                  <ul className="space-y-1.5">
                    {resources.fire_stations.map((f) => (
                      <li key={f.stationId} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-gray-300 truncate flex-1 min-w-0">{f.name}</span>
                        <span className="text-gray-400 flex-shrink-0">
                          인원 {f.availablePersonnel}/{f.personnelCount}
                        </span>
                        {f.hasRescueBoat && (
                          <span className="flex-shrink-0 text-xs bg-blue-500/20 text-blue-400 border border-blue-500/40 px-1 rounded">
                            구조정
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Ambulances */}
              <div className="bg-gray-800 rounded-lg p-3">
                <SectionHeader icon="🚑" title="구급차 (출동중)" count={resources.ambulances.length} />
                {resources.ambulances.length === 0 ? (
                  <p className="text-xs text-gray-600 text-center py-1">출동 구급차 없음</p>
                ) : (
                  <ul className="space-y-1.5">
                    {resources.ambulances.map((a) => (
                      <li key={a.ambulanceId} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-gray-300 font-mono">{a.callSign}</span>
                        <span className={`flex-shrink-0 font-medium ${AMBULANCE_STATUS_COLORS[a.status]}`}>
                          {AMBULANCE_STATUS_LABELS[a.status]}
                        </span>
                        {a.hasALS && (
                          <span className="flex-shrink-0 text-xs bg-purple-500/20 text-purple-400 border border-purple-500/40 px-1 rounded">
                            ALS
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* CCTV Cameras */}
              <div className="bg-gray-800 rounded-lg p-3">
                <SectionHeader icon="📹" title="CCTV 카메라" count={resources.cameras?.length ?? 0} />
                {!resources.cameras || resources.cameras.length === 0 ? (
                  <p className="text-xs text-gray-600 text-center py-1">인근 카메라 없음</p>
                ) : (
                  <ul className="space-y-1.5">
                    {resources.cameras.map((c: CCTVCamera) => {
                      const statusLabel = c.status === 'ONLINE' ? '온라인' : c.status === 'OFFLINE' ? '오프라인' : '점검중';
                      const statusColor = c.status === 'ONLINE' ? 'text-cyan-400' : c.status === 'OFFLINE' ? 'text-gray-400' : 'text-yellow-400';
                      return (
                        <li key={c.cameraId} className="flex items-center justify-between gap-2 text-xs">
                          <button
                            onClick={() => selectCamera(c)}
                            className="text-gray-300 truncate flex-1 min-w-0 text-left hover:text-cyan-300 transition-colors"
                          >
                            {c.name}
                          </button>
                          <span className={`flex-shrink-0 font-medium ${statusColor}`}>
                            {statusLabel}
                          </span>
                          {c.hasNightVision && (
                            <span className="flex-shrink-0 text-xs bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 px-1 rounded">
                              야간
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs text-gray-600 text-center py-3">자원 정보를 불러올 수 없습니다</p>
          )}
        </section>

        {/* Evacuation Routes */}
        <section>
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">대피 경로</p>

          {loadingRoutes ? (
            <div className="flex justify-center py-4">
              <div className="w-5 h-5 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
            </div>
          ) : routes.length === 0 ? (
            <div className="bg-gray-800 rounded-lg p-4 text-center">
              <p className="text-gray-600 text-xs">등록된 대피 경로가 없습니다</p>
            </div>
          ) : (
            <ul className="space-y-2">
              {routes.map((route, idx) => (
                <li key={idx} className="bg-gray-800 rounded-lg p-3">
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-gray-200 truncate">
                        {route.toFacility.name}
                      </p>
                      <p className="text-xs text-gray-500 capitalize">{route.toFacility.type === 'shelter' ? '대피소' : '병원'}</p>
                    </div>
                    <RouteStatusBadge status={route.routeStatus} />
                  </div>
                  <div className="flex gap-3 text-xs text-gray-400">
                    <span>{(route.distance / 1000).toFixed(1)}km</span>
                    <span>{route.travelTime}분 소요</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Actions */}
        <section className="pb-2">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">운영 조치</p>
          <div className="space-y-2">

            {/* Evacuation Order */}
            <div className="bg-gray-800 rounded-lg p-3 space-y-2">
              <p className="text-xs font-semibold text-gray-300">대피 명령</p>
              {hasEvacuationOrder ? (
                <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
                  <p className="text-xs text-red-400 font-semibold">대피 명령 발령됨</p>
                  {selectedArea.evacuationOrderedAt && (
                    <p className="text-xs text-red-500/60 mt-0.5">
                      {new Date(selectedArea.evacuationOrderedAt).toLocaleString('ko-KR')}
                    </p>
                  )}
                </div>
              ) : !evacuateConfirm ? (
                <button
                  onClick={() => setEvacuateConfirm(true)}
                  className="w-full flex items-center justify-center gap-2 bg-red-700 hover:bg-red-600 text-white rounded-lg py-2 text-xs font-semibold transition-colors"
                >
                  대피 명령 발령
                </button>
              ) : (
                <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-2 space-y-2">
                  <p className="text-xs text-red-400 font-semibold">
                    {selectedArea.name} 주민 {selectedArea.population.toLocaleString('ko-KR')}명에게 대피 명령을 발령합니다.
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={handleEvacuate}
                      disabled={evacuateLoading}
                      className="flex-1 bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg py-1.5 transition-colors"
                    >
                      {evacuateLoading ? '발령중...' : '확인 발령'}
                    </button>
                    <button
                      onClick={() => setEvacuateConfirm(false)}
                      className="flex-1 bg-gray-700 hover:bg-gray-600 text-gray-300 text-xs font-semibold rounded-lg py-1.5 transition-colors"
                    >
                      취소
                    </button>
                  </div>
                </div>
              )}
              {evacuateMsg && (
                <p className={`text-xs text-center px-2 py-1 rounded ${
                  evacuateMsg.includes('완료') ? 'bg-green-500/10 text-green-400' : 'bg-red-500/10 text-red-400'
                }`}>
                  {evacuateMsg}
                </p>
              )}
            </div>

            {/* Multi Ambulance Dispatch */}
            <div className="bg-gray-800 rounded-lg p-3 space-y-2">
              <p className="text-xs font-semibold text-gray-300">구급차 파견</p>
              <div className="flex items-center gap-2">
                <div className="flex gap-1">
                  {[1, 2, 3, 5].map((n) => (
                    <button
                      key={n}
                      onClick={() => setMultiCount(n)}
                      className={`text-xs px-2 py-1 rounded font-medium transition-colors ${
                        multiCount === n
                          ? 'bg-orange-600 text-white'
                          : 'bg-gray-700 text-gray-400 hover:bg-gray-600'
                      }`}
                    >
                      {n}대
                    </button>
                  ))}
                </div>
                <button
                  onClick={handleMultiDispatch}
                  disabled={multiLoading}
                  className="flex-1 bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg py-1.5 transition-colors flex items-center justify-center gap-1"
                >
                  {multiLoading ? (
                    <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : null}
                  파견
                </button>
              </div>
              {multiMsg && (
                <p className={`text-xs text-center px-2 py-1 rounded ${
                  multiMsg.includes('완료') ? 'bg-green-500/10 text-green-400' : 'bg-red-500/10 text-red-400'
                }`}>
                  {multiMsg}
                </p>
              )}

              {/* Single dispatch fallback */}
              <button
                onClick={handleDispatchAmbulance}
                disabled={dispatchLoading}
                className="w-full flex items-center justify-center gap-2 bg-gray-700 hover:bg-gray-600 disabled:opacity-50 text-gray-300 rounded-lg py-1.5 text-xs font-medium transition-colors"
              >
                {dispatchLoading ? (
                  <>
                    <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>출동중...</span>
                  </>
                ) : (
                  <span>가용 구급차 1대 자동 파견</span>
                )}
              </button>
              {dispatchMsg && (
                <p className={`text-xs text-center px-2 py-1 rounded ${
                  dispatchMsg.includes('완료') ? 'bg-green-500/10 text-green-400' : 'bg-red-500/10 text-red-400'
                }`}>
                  {dispatchMsg}
                </p>
              )}
            </div>

            {/* AI Analysis */}
            <button
              onClick={handleRequestAIAnalysis}
              className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white rounded-lg py-2.5 text-sm font-medium transition-colors"
            >
              <span>🤖</span>
              <span>AI 분석 요청</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
