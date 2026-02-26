'use client';

import type { Area, Shelter, Hospital, FireStation, Ambulance, CCTVCamera, EvacuationRoute } from '@/lib/types';
import { FLOOD_RISK_LABELS } from '@/lib/constants';

type AnyEntity = Area | Shelter | Hospital | FireStation | Ambulance | CCTVCamera | EvacuationRoute;

interface MapTooltipProps {
  x: number;
  y: number;
  object: AnyEntity;
  layer: string;
}

function isArea(obj: AnyEntity, layer: string): obj is Area {
  return layer === 'affected-areas' || layer === 'area-fallback' || 'areaId' in obj;
}

function isShelter(obj: AnyEntity, layer: string): obj is Shelter {
  return layer === 'shelters' || 'shelterId' in obj;
}

function isHospital(obj: AnyEntity, layer: string): obj is Hospital {
  return layer === 'hospitals' || 'hospitalId' in obj;
}

function isFireStation(obj: AnyEntity, layer: string): obj is FireStation {
  return layer === 'fire-stations' || 'stationId' in obj;
}

function isAmbulance(obj: AnyEntity, layer: string): obj is Ambulance {
  return layer === 'ambulances' || 'ambulanceId' in obj;
}

function isCCTVCamera(obj: AnyEntity, layer: string): obj is CCTVCamera {
  return layer === 'cameras' || 'cameraId' in obj;
}

function isEvacuationRoute(obj: AnyEntity, layer: string): obj is EvacuationRoute {
  return layer === 'evacuation-paths' || 'fromArea' in obj;
}

// 경로 상태 한국어 레이블
const ROUTE_STATUS_LABELS: Record<string, string> = {
  OPEN:    '통행 가능',
  FLOODED: '침수',
  BLOCKED: '차단',
};

export default function MapTooltip({ x, y, object, layer }: MapTooltipProps) {
  const style: React.CSSProperties = {
    position: 'absolute',
    left: x + 12,
    top: y + 12,
    pointerEvents: 'none',
    zIndex: 100,
  };

  let content: React.ReactNode = null;

  // Area tooltips handle both raw objects and GeoJSON feature properties
  const areaProps = isArea(object, layer)
    ? ('properties' in object ? (object as any).properties : object)
    : null;

  if (areaProps) {
    content = (
      <>
        <p className="font-semibold text-white">{areaProps.name}</p>
        <p className="text-xs text-gray-300 mt-0.5">
          홍수위험: <span className="font-medium text-yellow-400">{FLOOD_RISK_LABELS[areaProps.floodRisk] ?? areaProps.floodRisk}</span>
        </p>
        <p className="text-xs text-gray-300">수위: {areaProps.waterLevel}m</p>
        <p className="text-xs text-gray-300">인구: {Number(areaProps.population).toLocaleString()}명</p>
        {areaProps.precipitation != null && (
          <p className="text-xs text-blue-300">강수: {areaProps.precipitation}mm/h{areaProps.precipitationType && areaProps.precipitationType !== '없음' ? ` (${areaProps.precipitationType})` : ''}</p>
        )}
        {areaProps.temperature != null && (
          <p className="text-xs text-gray-300">기온: {areaProps.temperature}°C · 풍속: {areaProps.windSpeed ?? '-'}m/s</p>
        )}
        {(areaProps.precipitationForecast1h != null && areaProps.precipitationForecast1h > 0) && (
          <p className="text-xs text-orange-300">1h후 예상강수: {areaProps.precipitationForecast1h}mm</p>
        )}
      </>
    );
  } else if (isShelter(object, layer)) {
    const s = object as Shelter;
    content = (
      <>
        <p className="font-semibold text-white">{s.name}</p>
        <p className="text-xs text-gray-300 mt-0.5">대피소{s.isUnderground ? ' (지하)' : ''}</p>
        <p className="text-xs text-gray-300">수용: {s.currentOccupancy}/{s.capacity}명</p>
        {s.areaM2 != null && s.areaM2 > 0 && <p className="text-xs text-gray-300">면적: {s.areaM2.toLocaleString()}m²</p>}
        <p className="text-xs text-gray-300">상태: {s.status}</p>
      </>
    );
  } else if (isHospital(object, layer)) {
    const h = object as Hospital;
    content = (
      <>
        <p className="font-semibold text-white">{h.name}</p>
        <p className="text-xs text-gray-300 mt-0.5">{h.erClassification || '병원'}</p>
        <p className="text-xs text-gray-300">가용병상: {h.availableBeds}/{h.totalBeds}</p>
        {h.hasEmergencyRoom && <p className="text-xs text-red-400">응급실 운영중</p>}
        {h.phone && <p className="text-xs text-gray-300">전화: {h.phone}</p>}
        {h.hasAmbulance && <p className="text-xs text-blue-400">구급차 보유</p>}
      </>
    );
  } else if (isFireStation(object, layer)) {
    const f = object as FireStation;
    content = (
      <>
        <p className="font-semibold text-white">{f.name}</p>
        <p className="text-xs text-gray-300 mt-0.5">소방서</p>
        <p className="text-xs text-gray-300">인원: {f.availablePersonnel}/{f.personnelCount}명</p>
        {f.hasRescueBoat && <p className="text-xs text-blue-400">구조정 보유</p>}
      </>
    );
  } else if (isAmbulance(object, layer)) {
    const a = object as Ambulance;
    content = (
      <>
        <p className="font-semibold text-white">{a.callSign}</p>
        <p className="text-xs text-gray-300 mt-0.5">구급차</p>
        <p className="text-xs text-gray-300">상태: {a.status}</p>
        {a.hasALS && <p className="text-xs text-green-400">ALS 장비 보유</p>}
      </>
    );
  } else if (isCCTVCamera(object, layer)) {
    const c = object as CCTVCamera;
    const statusLabel = c.status === 'ONLINE' ? '온라인' : c.status === 'OFFLINE' ? '오프라인' : '점검중';
    const statusColor = c.status === 'ONLINE' ? 'text-cyan-400' : c.status === 'OFFLINE' ? 'text-gray-400' : 'text-yellow-400';
    content = (
      <>
        <p className="font-semibold text-white">{c.name}</p>
        <p className="text-xs text-gray-300 mt-0.5">CCTV 카메라</p>
        <p className={`text-xs font-medium ${statusColor}`}>상태: {statusLabel}</p>
        {c.resolution && <p className="text-xs text-gray-300">해상도: {c.resolution}</p>}
        {c.hasNightVision && <p className="text-xs text-cyan-400">야간촬영 지원</p>}
      </>
    );
  } else if (isEvacuationRoute(object, layer)) {
    const r = object as EvacuationRoute;
    const statusLabel = ROUTE_STATUS_LABELS[r.routeStatus] ?? r.routeStatus;
    const statusColor =
      r.routeStatus === 'OPEN' ? 'text-green-400' :
      r.routeStatus === 'FLOODED' ? 'text-red-400' :
      'text-gray-400';
    const facilityTypeLabel = r.toFacility.type === 'hospital' ? '병원' : '대피소';
    content = (
      <>
        <p className="font-semibold text-white">{r.fromArea.name} → {r.toFacility.name}</p>
        <p className="text-xs text-gray-300 mt-0.5">대피 경로 ({facilityTypeLabel})</p>
        <p className="text-xs text-gray-300">거리: {r.distance.toFixed(1)}km</p>
        <p className="text-xs text-gray-300">이동 시간: 약 {r.travelTime}분</p>
        <p className={`text-xs font-medium ${statusColor}`}>경로 상태: {statusLabel}</p>
      </>
    );
  }

  if (!content) return null;

  return (
    <div
      style={style}
      className="bg-gray-900/95 border border-gray-600 rounded-lg px-3 py-2 shadow-xl min-w-[160px]"
    >
      {content}
    </div>
  );
}
