'use client';

import { useState, type FormEvent } from 'react';
import { useAIQuery } from '@/hooks/useAIQuery';
import type { AIQueryResponse } from '@/lib/types';

interface QueryBarProps {
  onResult?: (result: AIQueryResponse | null) => void;
}

/**
 * Standalone query bar — manages its own useAIQuery state.
 * For the main AI panel use AIPanel.tsx which owns shared state.
 */
export default function QueryBar({ onResult }: QueryBarProps) {
  const [input, setInput] = useState('');
  const { query, loading, result } = useAIQuery();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!input.trim() || loading) return;
    await query(input.trim());
    onResult?.(result);
  }

  const SUGGESTIONS = [
    '강남구 가용 구급차 현황',
    '침수 위험 HIGH 지역 목록',
    '운영중인 대피소 수용 현황',
  ];

  return (
    <div className="p-3 space-y-2">
      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="질문을 입력하세요... (예: 강남구 가용 구급차 현황)"
          className="flex-1 bg-gray-800 border border-gray-600 rounded-lg px-3 py-2 text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
          disabled={loading}
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 disabled:text-gray-500 text-white rounded-lg px-4 py-2 text-sm font-medium transition-colors flex-shrink-0"
        >
          {loading ? (
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              분석중
            </span>
          ) : (
            '질문'
          )}
        </button>
      </form>

      {/* Suggestion chips */}
      <div className="flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            onClick={() => setInput(s)}
            className="text-xs bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-400 hover:text-gray-200 rounded-full px-2.5 py-1 transition-colors"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}
