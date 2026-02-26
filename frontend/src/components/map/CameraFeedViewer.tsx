'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import type { CCTVCamera } from '@/lib/types';

interface CameraFeedViewerProps {
  camera: CCTVCamera;
  onClose: () => void;
}

const STATUS_CONFIG = {
  ONLINE: { label: 'LIVE', bg: 'bg-red-600', textColor: 'text-red-400' },
  OFFLINE: { label: '신호 없음', bg: 'bg-gray-600', textColor: 'text-gray-400' },
  MAINTENANCE: { label: '점검중', bg: 'bg-yellow-600', textColor: 'text-yellow-400' },
} as const;

const TYPE_LABELS: Record<string, string> = {
  FLOOD_MONITORING: '침수 감시',
  TRAFFIC: '교통',
  INTERSECTION: '교차로',
};

type ViewMode = 'aerial' | 'street';

const KAKAO_KEY = process.env.NEXT_PUBLIC_KAKAO_MAP_KEY ?? '';

/** Load Kakao Maps SDK once, return a promise that resolves when ready. */
let kakaoPromise: Promise<void> | null = null;
function loadKakaoSDK(): Promise<void> {
  if (kakaoPromise) return kakaoPromise;
  if (!KAKAO_KEY) return Promise.reject(new Error('KAKAO_MAP_KEY not set'));

  // Already loaded
  if (typeof window !== 'undefined' && (window as any).kakao?.maps?.Roadview) {
    return Promise.resolve();
  }

  kakaoPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${KAKAO_KEY}&autoload=false&libraries=services`;
    script.onload = () => {
      const kakao = (window as any).kakao;
      if (!kakao?.maps?.load) {
        kakaoPromise = null;
        reject(new Error('Kakao SDK 로드 실패 — JavaScript 키를 확인하세요'));
        return;
      }
      kakao.maps.load(() => resolve());
    };
    script.onerror = () => {
      kakaoPromise = null; // allow retry
      reject(new Error('Kakao SDK 스크립트 로드 실패 — 플랫폼에 localhost:3000 등록 필요'));
    };
    document.head.appendChild(script);
  });
  return kakaoPromise;
}

/** Build an ESRI World Imagery tile URL from lat/lng at a given zoom. */
function getSatelliteTileUrl(lat: number, lng: number, zoom = 17): string {
  const n = Math.pow(2, zoom);
  const x = Math.floor(((lng + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n);
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${y}/${x}`;
}

/** Kakao Roadview component */
function KakaoRoadview({ lat, lng }: { lat: number; lng: number }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const init = useCallback(async () => {
    if (!containerRef.current) return;
    setLoading(true);
    setError(null);

    try {
      await loadKakaoSDK();
      const kakao = (window as any).kakao;
      const position = new kakao.maps.LatLng(lat, lng);
      const roadview = new kakao.maps.Roadview(containerRef.current, {});
      const client = new kakao.maps.RoadviewClient();

      client.getNearestPanoId(position, 300, (panoId: number) => {
        if (panoId === null) {
          setError('이 위치에 로드뷰가 없습니다');
          setLoading(false);
          return;
        }
        roadview.setPanoId(panoId, position);
        setLoading(false);
      });
    } catch (e: any) {
      setError(e.message || '로드뷰 로드 실패');
      setLoading(false);
    }
  }, [lat, lng]);

  useEffect(() => {
    init();
  }, [init]);

  return (
    <div className="absolute inset-0">
      <div ref={containerRef} className="w-full h-full" />
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center bg-gray-950">
          <div className="w-5 h-5 border-2 border-cyan-500/30 border-t-cyan-500 rounded-full animate-spin" />
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-gray-950">
          <div className="text-center space-y-1">
            <p className="text-gray-400 text-sm">{error}</p>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CameraFeedViewer({ camera, onClose }: CameraFeedViewerProps) {
  const [time, setTime] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('aerial');

  useEffect(() => {
    const update = () => setTime(new Date().toLocaleTimeString('ko-KR', { hour12: false }));
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, []);

  const cfg = STATUS_CONFIG[camera.status] ?? STATUS_CONFIG.OFFLINE;
  const { lat, lng } = camera.location;
  const hasStreetView = KAKAO_KEY.length > 0;

  return (
    <div className="absolute bottom-4 right-4 z-50 w-[400px] bg-gray-900/95 border border-gray-600 rounded-lg shadow-2xl overflow-hidden backdrop-blur-sm">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-700">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-xs font-bold text-white ${cfg.bg}`}>
            {cfg.label}
          </span>
          <span className="text-sm font-semibold text-white truncate">{camera.name}</span>
        </div>
        <div className="flex items-center gap-1 ml-2">
          {/* View mode toggle */}
          {camera.status === 'ONLINE' && hasStreetView && (
            <div className="flex bg-gray-800 rounded overflow-hidden mr-1">
              <button
                onClick={() => setViewMode('aerial')}
                className={`px-2 py-0.5 text-xs font-medium transition-colors ${
                  viewMode === 'aerial' ? 'bg-cyan-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                Aerial
              </button>
              <button
                onClick={() => setViewMode('street')}
                className={`px-2 py-0.5 text-xs font-medium transition-colors ${
                  viewMode === 'street' ? 'bg-cyan-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                Street
              </button>
            </div>
          )}
          <button
            onClick={onClose}
            className="flex-shrink-0 text-gray-400 hover:text-gray-100 transition-colors text-lg leading-none"
            aria-label="닫기"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Feed area */}
      <div className="relative w-full h-[240px] bg-gray-950 flex items-center justify-center overflow-hidden">
        {camera.status === 'ONLINE' ? (
          viewMode === 'street' ? (
            /* Kakao Roadview */
            <KakaoRoadview lat={lat} lng={lng} />
          ) : (
            <>
              {/* Satellite imagery from ESRI */}
              <img
                src={getSatelliteTileUrl(lat, lng, 17)}
                alt="aerial"
                className="absolute inset-0 w-full h-full object-cover scale-[1.8]"
                draggable={false}
              />
              {/* Adjacent tiles for fuller coverage */}
              {(() => {
                const n = Math.pow(2, 17);
                const x = Math.floor(((lng + 180) / 360) * n);
                const latRad = (lat * Math.PI) / 180;
                const y = Math.floor((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n);
                const base = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/17`;
                return (
                  <div className="absolute inset-0 grid grid-cols-3 grid-rows-3" style={{ transform: 'scale(1.1)', transformOrigin: 'center' }}>
                    {[-1, 0, 1].map(dy =>
                      [-1, 0, 1].map(dx => (
                        <img
                          key={`${dx}-${dy}`}
                          src={`${base}/${y + dy}/${x + dx}`}
                          alt=""
                          className="w-full h-full object-cover"
                          draggable={false}
                        />
                      ))
                    )}
                  </div>
                );
              })()}

              {/* Night vision tint for night vision cameras */}
              {camera.hasNightVision && (
                <div className="absolute inset-0 bg-green-900/20 mix-blend-overlay pointer-events-none" />
              )}

              {/* Scanline overlay */}
              <div
                className="absolute inset-0 pointer-events-none opacity-[0.06]"
                style={{
                  backgroundImage: 'repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(255,255,255,0.15) 2px, rgba(255,255,255,0.15) 4px)',
                }}
              />

              {/* Vignette */}
              <div className="absolute inset-0 pointer-events-none" style={{
                background: 'radial-gradient(ellipse at center, transparent 50%, rgba(0,0,0,0.6) 100%)',
              }} />

              {/* REC indicator + time */}
              <div className="absolute top-2 right-2 flex items-center gap-1.5 bg-black/50 px-2 py-1 rounded">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                <span className="text-xs font-mono text-white/90">REC</span>
                <span className="text-xs font-mono text-white/80 ml-1">{time}</span>
              </div>

              {/* Camera ID + coordinates */}
              <div className="absolute bottom-2 left-2 bg-black/50 px-2 py-1 rounded">
                <span className="text-xs font-mono text-white/70">{camera.cameraId}</span>
                <span className="text-xs font-mono text-white/40 ml-2">
                  {lat.toFixed(4)}, {lng.toFixed(4)}
                </span>
              </div>

              {/* Crosshair */}
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div className="w-8 h-8 border border-white/20 rounded-full" />
                <div className="absolute w-12 h-[1px] bg-white/10" />
                <div className="absolute w-[1px] h-12 bg-white/10" />
              </div>
            </>
          )
        ) : camera.status === 'MAINTENANCE' ? (
          <div className="text-center space-y-2">
            <div className="text-3xl">🔧</div>
            <p className="text-yellow-400 text-sm font-semibold">장비 점검중</p>
            <p className="text-gray-500 text-xs">예정된 유지보수 작업</p>
          </div>
        ) : (
          <div className="text-center space-y-2">
            <div className="text-3xl">📡</div>
            <p className="text-gray-400 text-sm font-semibold">신호 없음</p>
            <p className="text-gray-600 text-xs">카메라 연결이 끊어졌습니다</p>
          </div>
        )}
      </div>

      {/* Footer info */}
      <div className="px-3 py-2 border-t border-gray-700 flex items-center gap-3 text-xs text-gray-400">
        {camera.resolution && (
          <span className="bg-gray-800 px-1.5 py-0.5 rounded font-medium">{camera.resolution}</span>
        )}
        {camera.type && (
          <span>{TYPE_LABELS[camera.type] ?? camera.type}</span>
        )}
        {camera.hasNightVision && (
          <span className="text-green-400 ml-auto">NV</span>
        )}
      </div>
    </div>
  );
}
