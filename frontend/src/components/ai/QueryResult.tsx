'use client';

import { useState } from 'react';
import type { AIQueryResponse } from '@/lib/types';

interface QueryResultProps {
  loading: boolean;
  error: string | null;
  result: AIQueryResponse | null;
}

export default function QueryResult({ loading, error, result }: QueryResultProps) {
  const [cypherOpen, setCypherOpen] = useState(false);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-8 px-4">
        <div className="w-8 h-8 border-3 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
        <p className="text-sm text-gray-400">AI가 분석 중입니다...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-3 my-2 bg-red-900/30 border border-red-700 rounded-lg p-3">
        <p className="text-sm font-semibold text-red-400 mb-1">오류 발생</p>
        <p className="text-xs text-red-300">{error}</p>
      </div>
    );
  }

  if (!result) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-8 px-4 text-gray-600">
        <span className="text-3xl">🤖</span>
        <p className="text-xs text-center leading-relaxed">
          재난 상황에 대해 자연어로 질문하면
          <br />
          AI가 데이터를 분석해 드립니다.
        </p>
      </div>
    );
  }

  return (
    <div className="p-3 space-y-3">
      {/* Question */}
      <div className="bg-gray-800 rounded-lg p-3">
        <p className="text-xs text-gray-500 font-medium mb-1">질문</p>
        <p className="text-sm text-gray-200">{result.question}</p>
      </div>

      {/* Answer */}
      <div className="bg-blue-900/30 border border-blue-700/50 rounded-lg p-3">
        <p className="text-xs text-blue-400 font-medium mb-1">분석 결과</p>
        <p className="text-sm text-gray-200 leading-relaxed whitespace-pre-wrap">
          {result.result}
        </p>
      </div>

      {/* Data table if present */}
      {result.data && result.data.length > 0 && (
        <div className="bg-gray-800 rounded-lg overflow-hidden">
          <p className="text-xs text-gray-500 font-medium px-3 pt-2 pb-1">
            데이터 ({result.data.length}건)
          </p>
          <div className="overflow-x-auto max-h-48">
            <table className="w-full text-xs">
              <thead className="bg-gray-700 sticky top-0">
                <tr>
                  {Object.keys(result.data[0]).map((key) => (
                    <th
                      key={key}
                      className="text-left px-3 py-1.5 text-gray-300 font-medium whitespace-nowrap"
                    >
                      {key}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.data.map((row, i) => (
                  <tr
                    key={i}
                    className="border-t border-gray-700 hover:bg-gray-700/50"
                  >
                    {Object.values(row).map((val, j) => (
                      <td
                        key={j}
                        className="px-3 py-1.5 text-gray-300 whitespace-nowrap"
                      >
                        {String(val ?? '-')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Cypher query — collapsible */}
      {result.cypher_query && (
        <div className="bg-gray-800 rounded-lg overflow-hidden">
          <button
            onClick={() => setCypherOpen((o) => !o)}
            className="w-full flex items-center justify-between px-3 py-2 text-xs text-gray-400 hover:text-gray-200 hover:bg-gray-700 transition-colors"
          >
            <span className="font-medium">Cypher 쿼리</span>
            <span>{cypherOpen ? '▲' : '▼'}</span>
          </button>
          {cypherOpen && (
            <pre className="px-3 pb-3 text-xs text-green-400 font-mono overflow-x-auto whitespace-pre-wrap break-all">
              {result.cypher_query}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
