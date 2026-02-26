'use client';

import { useEffect } from 'react';
import { useUIStore } from '@/stores/uiStore';
import { useDisasterStore } from '@/stores/disasterStore';
import FilterPanel from './FilterPanel';
import ResourceStatus from './ResourceStatus';
import CommandPanel from './CommandPanel';
import AlertFeed from './AlertFeed';
import AreaDetailPanel from './AreaDetailPanel';

export default function Sidebar() {
  const sidebarOpen = useUIStore((s) => s.sidebarOpen);
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);

  const selectedArea = useDisasterStore((s) => s.selectedArea);
  const selectArea = useDisasterStore((s) => s.selectArea);

  // Auto-open sidebar when an area is selected.
  // Intentionally omitting sidebarOpen/toggleSidebar from deps — we only want
  // this to fire when selectedArea changes, not on every sidebar toggle.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (selectedArea && !sidebarOpen) {
      toggleSidebar();
    }
  }, [selectedArea]);

  return (
    <>
      {/* Toggle button — always visible */}
      <button
        onClick={toggleSidebar}
        className="absolute left-0 top-1/2 -translate-y-1/2 z-30 bg-gray-800 hover:bg-gray-700 border border-gray-600 text-gray-300 rounded-r-lg px-1 py-4 transition-all duration-200 shadow-lg"
        aria-label={sidebarOpen ? '사이드바 닫기' : '사이드바 열기'}
        style={{ left: sidebarOpen ? 380 : 0 }}
      >
        <span className="text-xs font-bold select-none">
          {sidebarOpen ? '◀' : '▶'}
        </span>
      </button>

      {/* Sidebar panel */}
      <aside
        className="absolute left-0 top-0 h-full z-20 flex flex-col bg-gray-900/95 border-r border-gray-700 backdrop-blur-sm shadow-2xl overflow-hidden transition-transform duration-300"
        style={{
          width: 380,
          transform: sidebarOpen ? 'translateX(0)' : 'translateX(-100%)',
        }}
      >
        {selectedArea ? (
          /* ── Area detail view ── */
          <>
            {/* Breadcrumb header */}
            <div className="px-4 py-3 border-b border-gray-700 flex items-center gap-2 flex-shrink-0">
              <button
                onClick={() => selectArea(null)}
                className="flex items-center gap-1.5 text-gray-400 hover:text-gray-200 transition-colors group"
                aria-label="개요로 돌아가기"
              >
                <span className="text-sm group-hover:-translate-x-0.5 transition-transform">◀</span>
                <span className="text-xs">개요</span>
              </button>
              <span className="text-gray-600 text-xs mx-1">/</span>
              <span className="text-sm font-semibold text-white truncate flex-1 min-w-0">
                {selectedArea.name}
              </span>
              <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse flex-shrink-0" />
            </div>

            {/* Area detail panel fills the rest */}
            <div className="flex-1 min-h-0 overflow-hidden">
              <AreaDetailPanel />
            </div>
          </>
        ) : (
          /* ── Overview (default) ── */
          <>
            {/* Header */}
            <div className="px-4 py-3 border-b border-gray-700 flex items-center gap-3 flex-shrink-0">
              <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
              <span className="text-sm font-bold text-white tracking-wide">
                MANPASIKJUK AI
              </span>
              <span className="ml-auto text-xs text-gray-500 font-mono">
                LIVE
              </span>
            </div>

            {/* Scrollable content */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col">
              {/* Filter panel */}
              <div className="border-b border-gray-700 flex-shrink-0">
                <FilterPanel />
              </div>

              {/* Resource status */}
              <div className="border-b border-gray-700 flex-shrink-0">
                <ResourceStatus />
              </div>

              {/* Command panel */}
              <div className="border-b border-gray-700 flex-shrink-0">
                <CommandPanel />
              </div>

              {/* Alert feed — grows to fill remaining space */}
              <div className="flex-1 min-h-0">
                <AlertFeed />
              </div>
            </div>
          </>
        )}
      </aside>
    </>
  );
}
