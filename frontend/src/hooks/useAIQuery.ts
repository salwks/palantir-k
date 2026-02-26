'use client';

import { useState, useCallback } from 'react';
import type { AIQueryResponse } from '@/lib/types';
import { queryAI } from '@/lib/api';

interface UseAIQueryReturn {
  query: (question: string) => Promise<void>;
  loading: boolean;
  error: string | null;
  result: AIQueryResponse | null;
  reset: () => void;
}

export function useAIQuery(): UseAIQueryReturn {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AIQueryResponse | null>(null);

  const query = useCallback(async (question: string) => {
    if (!question.trim()) return;

    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const response = await queryAI(question.trim());
      setResult(response);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : '알 수 없는 오류가 발생했습니다.';
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  const reset = useCallback(() => {
    setLoading(false);
    setError(null);
    setResult(null);
  }, []);

  return { query, loading, error, result, reset };
}
