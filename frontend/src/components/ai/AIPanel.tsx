'use client';

import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { useUIStore } from '@/stores/uiStore';
import { useAIQuery } from '@/hooks/useAIQuery';
import { fetchRecommendations } from '@/lib/api';
import type { Recommendation } from '@/lib/types';
import QueryResult from './QueryResult';
import RecommendationCard from './RecommendationCard';

export default function AIPanel() {
  const aiPanelOpen = useUIStore((s) => s.aiPanelOpen);
  const toggleAIPanel = useUIStore((s) => s.toggleAIPanel);
  const prefillQuery = useUIStore((s) => s.prefillQuery);
  const clearPrefillQuery = useUIStore((s) => s.clearPrefillQuery);

  const { query, loading, error, result } = useAIQuery();
  const [inputValue, setInputValue] = useState('');

  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [recsLoading, setRecsLoading] = useState(false);

  const SUGGESTIONS = [
    '강남구 가용 구급차 현황',
    '침수 위험 HIGH 지역 목록',
    '운영중인 대피소 수용 현황',
    '가용 병상 수 상위 병원',
  ];

  // When the panel opens with a prefilled query, populate the input and clear the store value
  useEffect(() => {
    if (aiPanelOpen && prefillQuery) {
      setInputValue(prefillQuery);
      clearPrefillQuery();
    }
  }, [aiPanelOpen, prefillQuery, clearPrefillQuery]);

  const loadRecommendations = useCallback(async () => {
    setRecsLoading(true);
    try {
      const recs = await fetchRecommendations();
      setRecommendations(recs);
    } catch (err) {
      console.error('[AIPanel] fetchRecommendations error:', err);
    } finally {
      setRecsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (aiPanelOpen) {
      loadRecommendations();
    }
  }, [aiPanelOpen, loadRecommendations]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!inputValue.trim() || loading) return;
    await query(inputValue.trim());
  }

  function handleStatusChange(id: string, status: Recommendation['status']) {
    setRecommendations((prev) =>
      prev.map((r) => (r.id === id ? { ...r, status } : r)),
    );
  }

  return (
    <>
      {/* Toggle button — fixed top-right, always visible */}
      <button
        onClick={toggleAIPanel}
        className="absolute top-4 right-4 z-30 bg-blue-600 hover:bg-blue-500 text-white rounded-xl px-4 py-2 text-sm font-semibold shadow-lg transition-all duration-200 flex items-center gap-2"
        aria-label="AI 분석 패널 토글"
      >
        <span>🤖</span>
        <span>AI 분석</span>
        {aiPanelOpen && <span className="text-blue-200 text-xs">▶</span>}
      </button>

      {/* Slide-in panel from right */}
      <aside
        className="absolute right-0 top-0 h-full z-20 flex flex-col bg-gray-900/95 border-l border-gray-700 backdrop-blur-sm shadow-2xl overflow-hidden transition-transform duration-300"
        style={{
          width: 400,
          transform: aiPanelOpen ? 'translateX(0)' : 'translateX(100%)',
        }}
      >
        {/* Header — pushed down to clear toggle button */}
        <div className="px-4 pt-16 pb-3 border-b border-gray-700 flex items-center gap-3 flex-shrink-0">
          <span className="text-lg">🤖</span>
          <span className="text-sm font-bold text-white">AI 재난 분석</span>
          <button
            onClick={toggleAIPanel}
            className="ml-auto text-gray-500 hover:text-gray-300 text-lg leading-none transition-colors"
            aria-label="패널 닫기"
          >
            ✕
          </button>
        </div>

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto flex flex-col">

          {/* ── Natural language query section ── */}
          <div className="border-b border-gray-700 flex-shrink-0">
            <div className="px-3 pt-3 pb-1">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
                자연어 질의
              </p>
            </div>

            {/* Input form */}
            <form onSubmit={handleSubmit} className="px-3 pb-2 flex gap-2">
              <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="질문을 입력하세요... (예: 강남구 가용 구급차 현황)"
                className="flex-1 bg-gray-800 border border-gray-600 rounded-lg px-3 py-2 text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors min-w-0"
                disabled={loading}
              />
              <button
                type="submit"
                disabled={loading || !inputValue.trim()}
                className="bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 disabled:text-gray-500 text-white rounded-lg px-3 py-2 text-sm font-medium transition-colors flex-shrink-0 flex items-center gap-1.5"
              >
                {loading ? (
                  <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  '질문'
                )}
              </button>
            </form>

            {/* Suggestion chips */}
            <div className="px-3 pb-3 flex flex-wrap gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => setInputValue(s)}
                  className="text-xs bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-400 hover:text-gray-200 rounded-full px-2.5 py-1 transition-colors"
                >
                  {s}
                </button>
              ))}
            </div>

            {/* Result */}
            <QueryResult loading={loading} error={error} result={result} />
          </div>

          {/* ── Recommendations section ── */}
          <div className="p-3 space-y-3 flex-1">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
                AI 권고 사항
              </p>
              <button
                onClick={loadRecommendations}
                disabled={recsLoading}
                className="text-xs text-gray-500 hover:text-gray-300 transition-colors disabled:opacity-50"
              >
                {recsLoading ? '로딩중...' : '새로고침'}
              </button>
            </div>

            {recsLoading ? (
              <div className="flex justify-center py-6">
                <div className="w-6 h-6 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
              </div>
            ) : recommendations.length === 0 ? (
              <div className="text-center py-6 text-gray-600">
                <p className="text-2xl mb-2">📋</p>
                <p className="text-xs">현재 AI 권고 사항이 없습니다.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {recommendations.map((rec) => (
                  <RecommendationCard
                    key={rec.id}
                    recommendation={rec}
                    onStatusChange={handleStatusChange}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}
