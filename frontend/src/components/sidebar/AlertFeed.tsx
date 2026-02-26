'use client';

import { useEffect, useRef } from 'react';
import { useUIStore } from '@/stores/uiStore';
import type { SSEEvent } from '@/lib/types';

const EVENT_ICONS: Record<string, string> = {
  disaster_update: '🌊',
  area_update: '📍',
  ambulance_update: '🚑',
  resource_alert: '⚠️',
  recommendation: '🤖',
  alert: '🔔',
  message: '📡',
  shelter_update: '🏠',
  evacuation_order: '🚨',
  action_executed: '⚡',
  weather_update: '🌤️',
  weather_alert: '⛈️',
};

const HIGHLIGHT_EVENTS = new Set(['evacuation_order', 'weather_alert']);

function formatTime(iso: string) {
  try {
    return new Date(iso).toLocaleTimeString('ko-KR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

const AMBULANCE_STATUS_KO: Record<string, string> = {
  AVAILABLE: '대기',
  DISPATCHED: '출동',
  EN_ROUTE: '이동중',
  ON_SCENE: '현장 도착',
  RETURNING: '복귀중',
};

function extractMessage(event: SSEEvent): string {
  if (typeof event.data === 'string') return event.data;
  if (event.data?.message) return event.data.message;
  if (event.data?.description) return event.data.description;

  const d = event.data;
  switch (event.event) {
    case 'ambulance_update': {
      const name = d?.callSign ?? d?.ambulanceId ?? '구급차';
      const status = AMBULANCE_STATUS_KO[d?.status] ?? d?.status ?? '';
      return `${name} — ${status}`;
    }
    case 'area_update': {
      const area = d?.name ?? d?.areaId ?? '구역';
      const parts: string[] = [area];
      if (d?.waterLevel != null) parts.push(`수위 ${d.waterLevel}cm`);
      if (d?.floodRisk) parts.push(`위험도 ${d.floodRisk}`);
      return parts.join(' · ');
    }
    case 'shelter_update': {
      const shelter = d?.name ?? d?.shelterId ?? '대피소';
      const st = d?.status === 'OPEN' ? '개방' : d?.status === 'CLOSED' ? '폐쇄' : d?.status === 'FULL' ? '만실' : d?.status;
      return `${shelter} — ${st}`;
    }
    case 'evacuation_order': {
      const areaName = d?.name ?? d?.areaId ?? '구역';
      return `${areaName} 대피 명령 발령`;
    }
    case 'action_executed': {
      const action = d?.action ?? '조치';
      return `${action} 실행 완료`;
    }
    case 'disaster_update': {
      return d?.title ?? d?.type ?? '재난 상황 업데이트';
    }
    case 'resource_alert': {
      return d?.detail ?? '자원 알림';
    }
    case 'weather_update': {
      const area = d?.name ?? d?.areaId ?? '구역';
      const parts: string[] = [area];
      if (d?.skyCondition) parts.push(d.skyCondition);
      if (d?.precipitation != null) parts.push(`강수 ${d.precipitation}mm`);
      if (d?.temperature != null) parts.push(`${d.temperature}°C`);
      return parts.join(' · ');
    }
    case 'weather_alert': {
      return d?.message ?? `${d?.name ?? '구역'} 강수 경보`;
    }
    case 'recommendation': {
      return d?.type ? `AI 추천: ${d.type}` : 'AI 추천 수신';
    }
    default:
      return '이벤트 수신';
  }
}

function AlertItem({ event }: { event: SSEEvent }) {
  const icon = EVENT_ICONS[event.event] ?? '📡';
  const message = extractMessage(event);
  const isHighlight = HIGHLIGHT_EVENTS.has(event.event);

  return (
    <div
      className={`flex gap-2 py-2 px-3 border-b transition-colors ${
        isHighlight
          ? 'border-red-500/30 bg-red-500/10 hover:bg-red-500/15'
          : 'border-gray-700/50 hover:bg-gray-800/60'
      }`}
    >
      <span className="text-base flex-shrink-0 mt-0.5">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-gray-500 font-mono">
          {formatTime(event.timestamp)}
          <span className={`ml-2 ${isHighlight ? 'text-red-400 font-semibold' : 'text-gray-600'}`}>
            {event.event}
          </span>
        </p>
        <p className={`text-xs mt-0.5 break-words leading-relaxed ${
          isHighlight ? 'text-red-300 font-semibold' : 'text-gray-200'
        }`}>
          {message}
        </p>
      </div>
    </div>
  );
}

export default function AlertFeed() {
  const alerts = useUIStore((s) => s.alerts);
  const clearAlerts = useUIStore((s) => s.clearAlerts);
  const feedRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to top (newest first)
  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = 0;
    }
  }, [alerts.length]);

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-700">
        <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
          실시간 알림
          {alerts.length > 0 && (
            <span className="ml-2 bg-red-500 text-white rounded-full px-1.5 py-0.5 text-xs font-bold">
              {alerts.length}
            </span>
          )}
        </h3>
        {alerts.length > 0 && (
          <button
            onClick={clearAlerts}
            className="text-xs text-gray-500 hover:text-gray-300 transition-colors"
          >
            지우기
          </button>
        )}
      </div>

      <div
        ref={feedRef}
        className="flex-1 overflow-y-auto scrollbar-thin scrollbar-thumb-gray-600"
      >
        {alerts.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-600">
            <span className="text-3xl mb-2">📡</span>
            <p className="text-xs">실시간 이벤트 대기중...</p>
          </div>
        ) : (
          alerts.map((alert, idx) => (
            <AlertItem key={`${alert.timestamp}-${idx}`} event={alert} />
          ))
        )}
      </div>
    </div>
  );
}
