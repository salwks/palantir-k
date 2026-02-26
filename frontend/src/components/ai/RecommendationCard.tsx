'use client';

import { useState } from 'react';
import type { Recommendation, ActionExecutionResult } from '@/lib/types';
import { approveRecommendation, rejectRecommendation } from '@/lib/api';

const STATUS_STYLES = {
  PENDING: 'bg-yellow-900/40 border-yellow-600 text-yellow-400',
  APPROVED: 'bg-green-900/40 border-green-600 text-green-400',
  REJECTED: 'bg-red-900/40 border-red-600 text-red-400',
};

const STATUS_LABELS = {
  PENDING: '대기중',
  APPROVED: '승인됨',
  REJECTED: '거부됨',
};

const TYPE_COLORS: Record<string, string> = {
  EVACUATION: 'bg-orange-900/50 text-orange-300 border-orange-700',
  RESOURCE_DISPATCH: 'bg-blue-900/50 text-blue-300 border-blue-700',
  SHELTER_OPEN: 'bg-green-900/50 text-green-300 border-green-700',
  ALERT: 'bg-red-900/50 text-red-300 border-red-700',
  default: 'bg-gray-800 text-gray-300 border-gray-600',
};

interface RecommendationCardProps {
  recommendation: Recommendation;
  onStatusChange?: (id: string, status: Recommendation['status']) => void;
}

export default function RecommendationCard({
  recommendation: rec,
  onStatusChange,
}: RecommendationCardProps) {
  const [status, setStatus] = useState<Recommendation['status']>(rec.status);
  const [loading, setLoading] = useState<'approve' | 'reject' | null>(null);
  const [executionResults, setExecutionResults] = useState<ActionExecutionResult[] | null>(
    rec.executionResults ?? null,
  );

  const isPending = status === 'PENDING';

  async function handleApprove() {
    if (!isPending) return;
    setLoading('approve');
    try {
      const result = await approveRecommendation(rec.id) as any;
      setStatus('APPROVED');
      if (result?.executionResults) {
        setExecutionResults(result.executionResults);
      }
      onStatusChange?.(rec.id, 'APPROVED');
    } catch (err) {
      console.error('[RecommendationCard] approve error:', err);
    } finally {
      setLoading(null);
    }
  }

  async function handleReject() {
    if (!isPending) return;
    setLoading('reject');
    try {
      await rejectRecommendation(rec.id);
      setStatus('REJECTED');
      onStatusChange?.(rec.id, 'REJECTED');
    } catch (err) {
      console.error('[RecommendationCard] reject error:', err);
    } finally {
      setLoading(null);
    }
  }

  const typeColor = TYPE_COLORS[rec.type] ?? TYPE_COLORS.default;
  const confidencePct = Math.round(rec.confidence * 100);

  return (
    <div className={`rounded-lg border p-3 space-y-2.5 ${STATUS_STYLES[status]}`}>
      {/* Header row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap gap-1.5 items-center">
          <span
            className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${typeColor}`}
          >
            {rec.type}
          </span>
          <span
            className={`text-xs px-2 py-0.5 rounded-full border font-medium ${STATUS_STYLES[status]}`}
          >
            {STATUS_LABELS[status]}
          </span>
        </div>
        {/* Confidence meter */}
        <div className="flex-shrink-0 flex flex-col items-end gap-0.5">
          <span className="text-xs font-bold text-white">{confidencePct}%</span>
          <div className="w-16 h-1.5 bg-gray-700 rounded-full overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-yellow-500 to-green-500"
              style={{ width: `${confidencePct}%` }}
            />
          </div>
          <span className="text-xs text-gray-500">신뢰도</span>
        </div>
      </div>

      {/* Description */}
      <p className="text-sm text-gray-200 leading-relaxed">{rec.description}</p>

      {/* Actions list */}
      {rec.actions.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs text-gray-500 font-medium">조치 계획</p>
          {rec.actions.map((action, i) => (
            <div
              key={i}
              className="flex gap-2 bg-gray-900/50 rounded px-2 py-1.5"
            >
              <span className="text-xs text-gray-500 font-mono flex-shrink-0">
                {action.type}
              </span>
              <div className="min-w-0">
                <p className="text-xs text-gray-300 font-medium truncate">
                  {action.targetName}
                </p>
                <p className="text-xs text-gray-500 break-words">{action.detail}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Approve / Reject buttons */}
      {isPending && (
        <div className="flex gap-2 pt-1">
          <button
            onClick={handleApprove}
            disabled={loading !== null}
            className="flex-1 bg-green-700 hover:bg-green-600 disabled:opacity-50 text-white text-xs font-semibold rounded-lg py-2 transition-colors flex items-center justify-center gap-1.5"
          >
            {loading === 'approve' ? (
              <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              '✓'
            )}
            승인
          </button>
          <button
            onClick={handleReject}
            disabled={loading !== null}
            className="flex-1 bg-red-800 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg py-2 transition-colors flex items-center justify-center gap-1.5"
          >
            {loading === 'reject' ? (
              <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              '✕'
            )}
            거부
          </button>
        </div>
      )}

      {/* Execution Results */}
      {executionResults && executionResults.length > 0 && (
        <div className="space-y-1 pt-1 border-t border-gray-700/50">
          <p className="text-xs text-gray-500 font-medium">실행 결과</p>
          {executionResults.map((r, i) => (
            <div
              key={i}
              className={`flex items-start gap-2 rounded px-2 py-1.5 text-xs ${
                r.success
                  ? 'bg-green-900/30 text-green-300'
                  : 'bg-red-900/30 text-red-300'
              }`}
            >
              <span className="flex-shrink-0 mt-0.5">{r.success ? '✓' : '✕'}</span>
              <div className="min-w-0">
                <span className="font-mono text-gray-400">{r.action}</span>
                {r.success ? (
                  <p className="text-green-400">
                    {r.callSign && `${r.callSign} 출동 완료`}
                    {r.name && !r.callSign && `${r.name} 실행 완료`}
                    {!r.callSign && !r.name && '실행 완료'}
                  </p>
                ) : (
                  <p className="text-red-400">{r.error}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
