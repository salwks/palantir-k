'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useDisasterStore } from '@/stores/disasterStore';

const EVENT_ID = 'EVT-2024-001';

const SPEED_OPTIONS: { label: string; value: number }[] = [
  { label: '0.5x', value: 0.5 },
  { label: '1x', value: 1 },
  { label: '2x', value: 2 },
];

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('ko-KR', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Seoul',
  });
}

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Seoul',
  });
}

export default function TimelineSlider() {
  const snapshots = useDisasterStore((s) => s.snapshots);
  const currentSnapshotIndex = useDisasterStore((s) => s.currentSnapshotIndex);
  const isPlaying = useDisasterStore((s) => s.isPlaying);
  const isPlaybackMode = useDisasterStore((s) => s.isPlaybackMode);
  const fetchSnapshots = useDisasterStore((s) => s.fetchSnapshots);
  const setSnapshotIndex = useDisasterStore((s) => s.setSnapshotIndex);
  const togglePlay = useDisasterStore((s) => s.togglePlay);
  const returnToLive = useDisasterStore((s) => s.returnToLive);

  const [speed, setSpeed] = useState<number>(1);
  const [isLoading, setIsLoading] = useState(false);
  const [currentTime, setCurrentTime] = useState('--:--');
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Set current time on client only (avoid hydration mismatch)
  useEffect(() => {
    setCurrentTime(
      new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Seoul' })
    );
  }, []);

  // Fetch snapshots on mount
  useEffect(() => {
    if (snapshots.length === 0) {
      setIsLoading(true);
      fetchSnapshots(EVENT_ID).finally(() => setIsLoading(false));
    }
  }, [fetchSnapshots, snapshots.length]);

  // Auto-advance playback
  const advanceSnapshot = useCallback(() => {
    const state = useDisasterStore.getState();
    const { snapshots: snaps, currentSnapshotIndex: idx } = state;
    if (!snaps.length) return;

    if (idx >= snaps.length - 1) {
      // Reached end — stop
      useDisasterStore.getState().togglePlay();
      return;
    }
    setSnapshotIndex(idx + 1);
  }, [setSnapshotIndex]);

  useEffect(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (isPlaying) {
      const ms = Math.round(1000 / speed);
      intervalRef.current = setInterval(advanceSnapshot, ms);
    }
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [isPlaying, speed, advanceSnapshot]);

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const idx = Number(e.target.value);
    if (isPlaying) togglePlay();
    setSnapshotIndex(idx);
  };

  const handlePlayPause = () => {
    if (!snapshots.length) return;
    // If at end, restart from beginning
    if (!isPlaying && currentSnapshotIndex >= snapshots.length - 1) {
      setSnapshotIndex(0);
    }
    togglePlay();
  };

  const currentSnapshot = snapshots[currentSnapshotIndex] ?? null;
  const totalSnapshots = snapshots.length;

  // Tick timestamps to show below slider
  const tickCount = 5;
  const ticks = totalSnapshots > 0
    ? Array.from({ length: tickCount }, (_, i) => {
        const idx = Math.round((i / (tickCount - 1)) * (totalSnapshots - 1));
        return { idx, label: formatShortTime(snapshots[idx].timestamp) };
      })
    : [];

  return (
    <div className="absolute bottom-0 left-0 right-0 z-20 bg-gray-900/95 border-t border-gray-700/60 backdrop-blur-md">
      {/* Playback mode banner */}
      {isPlaybackMode && (
        <div className="flex items-center justify-center gap-2 px-4 py-1 bg-amber-500/10 border-b border-amber-500/20 text-amber-400 text-xs font-medium">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
          재생 모드 — 과거 데이터를 표시 중입니다
        </div>
      )}

      <div className="px-4 py-3 max-w-screen-xl mx-auto">
        <div className="flex items-center gap-3">
          {/* Play / Pause button */}
          <button
            onClick={handlePlayPause}
            disabled={isLoading || totalSnapshots === 0}
            className="flex-shrink-0 w-8 h-8 bg-gray-700 hover:bg-blue-600 disabled:opacity-40 disabled:cursor-not-allowed rounded-full flex items-center justify-center text-gray-200 transition-colors"
            aria-label={isPlaying ? '일시정지' : '재생'}
            title={isPlaying ? '일시정지' : '재생'}
          >
            {isLoading ? (
              <span className="w-3 h-3 border-2 border-gray-400/30 border-t-gray-400 rounded-full animate-spin" />
            ) : isPlaying ? (
              <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24">
                <rect x="6" y="4" width="4" height="16" rx="1" />
                <rect x="14" y="4" width="4" height="16" rx="1" />
              </svg>
            ) : (
              <svg className="w-3 h-3 translate-x-px" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5.14v14l11-7-11-7z" />
              </svg>
            )}
          </button>

          {/* Speed selector */}
          <div className="flex-shrink-0 flex items-center gap-0.5 bg-gray-800 rounded-full px-1 py-0.5">
            {SPEED_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setSpeed(opt.value)}
                className={`px-2 py-0.5 text-xs rounded-full transition-colors ${
                  speed === opt.value
                    ? 'bg-blue-600 text-white font-semibold'
                    : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Slider + ticks */}
          <div className="flex-1 flex flex-col gap-1 min-w-0">
            <div className="relative">
              <input
                type="range"
                min={0}
                max={Math.max(0, totalSnapshots - 1)}
                value={currentSnapshotIndex}
                onChange={handleSliderChange}
                disabled={isLoading || totalSnapshots === 0}
                className="w-full h-1.5 bg-gray-700 rounded-full accent-blue-500 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              />
            </div>
            {/* Tick labels */}
            {ticks.length > 0 && (
              <div className="flex justify-between text-xs text-gray-600 px-0.5">
                {ticks.map(({ idx, label }) => (
                  <span key={idx} className="leading-none">{label}</span>
                ))}
              </div>
            )}
          </div>

          {/* Current timestamp display */}
          <div className="flex-shrink-0 text-xs font-mono min-w-[110px] text-right">
            {isLoading ? (
              <span className="text-gray-600">불러오는 중...</span>
            ) : currentSnapshot ? (
              <span className={isPlaybackMode ? 'text-amber-400' : 'text-gray-400'}>
                {formatTimestamp(currentSnapshot.timestamp)}
              </span>
            ) : (
              <span className="text-gray-600">
                {currentTime}
              </span>
            )}
          </div>

          {/* Snapshot counter */}
          {totalSnapshots > 0 && (
            <div className="flex-shrink-0 text-xs text-gray-600 font-mono min-w-[50px] text-right">
              {currentSnapshotIndex + 1}/{totalSnapshots}
            </div>
          )}

          {/* Live button */}
          {isPlaybackMode && (
            <button
              onClick={returnToLive}
              className="flex-shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full bg-green-600/20 border border-green-600/40 text-green-400 text-xs font-medium hover:bg-green-600/30 transition-colors"
              title="실시간 데이터로 돌아가기"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
              LIVE
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
