'use client';

import { useEffect } from 'react';
import dynamic from 'next/dynamic';

import { useDisasterStore } from '@/stores/disasterStore';
import { useResourceStore } from '@/stores/resourceStore';
import { useSSE } from '@/hooks/useSSE';
import Sidebar from '@/components/sidebar/Sidebar';
import AIPanel from '@/components/ai/AIPanel';
import TimelineSlider from '@/components/timeline/TimelineSlider';

// DeckGL must be dynamically imported (no SSR) because it relies on WebGL
const DeckGLMap = dynamic(() => import('@/components/map/DeckGLMap'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center bg-gray-950">
      <div className="flex flex-col items-center gap-4">
        <div className="w-12 h-12 border-4 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
        <p className="text-gray-400 text-sm">지도 로딩중...</p>
      </div>
    </div>
  ),
});

function SSEConnector() {
  const { connected } = useSSE();
  return (
    <div
      className="absolute bottom-16 right-4 z-30 flex items-center gap-1.5 text-xs text-gray-500 bg-gray-900/70 rounded-full px-2.5 py-1 pointer-events-none"
      title={connected ? 'SSE 연결됨' : 'SSE 연결 끊김'}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          connected ? 'bg-green-500 animate-pulse' : 'bg-red-500'
        }`}
      />
      {connected ? 'LIVE' : 'OFFLINE'}
    </div>
  );
}

export default function DashboardPage() {
  const fetchInitialData = useDisasterStore((s) => s.fetchInitialData);
  const fetchAllResources = useResourceStore((s) => s.fetchAllResources);

  useEffect(() => {
    fetchInitialData();
    fetchAllResources();
  }, [fetchInitialData, fetchAllResources]);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-gray-950">
      {/* Full-viewport map */}
      <div className="absolute inset-0">
        <DeckGLMap />
      </div>

      {/* Left sidebar overlay */}
      <Sidebar />

      {/* Right AI panel overlay */}
      <AIPanel />

      {/* SSE connection indicator */}
      <SSEConnector />

      {/* Bottom timeline */}
      <TimelineSlider />
    </main>
  );
}
