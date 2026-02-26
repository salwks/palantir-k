'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import type { SSEEvent } from '@/lib/types';
import { API_BASE_URL } from '@/lib/api';
import { SSE_RECONNECT_BASE_DELAY, SSE_RECONNECT_MAX_DELAY } from '@/lib/constants';
import { useUIStore } from '@/stores/uiStore';
import { useDisasterStore } from '@/stores/disasterStore';
import { useResourceStore } from '@/stores/resourceStore';

const SSE_URL = `${API_BASE_URL}/api/v1/stream/events`;

export function useSSE() {
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<SSEEvent | null>(null);

  const addAlert = useUIStore((s) => s.addAlert);
  const updateArea = useDisasterStore((s) => s.updateArea);
  const updateShelter = useResourceStore((s) => s.updateShelter);

  const esRef = useRef<EventSource | null>(null);
  const retryDelayRef = useRef(SSE_RECONNECT_BASE_DELAY);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const handleEvent = useCallback(
    (raw: MessageEvent) => {
      try {
        const payload = JSON.parse(raw.data as string);
        const sseEvent: SSEEvent = {
          event: raw.type ?? 'message',
          data: payload,
          timestamp: new Date().toISOString(),
        };

        setLastEvent(sseEvent);

        // Route to appropriate store updates
        switch (sseEvent.event) {
          case 'area_update':
            addAlert(sseEvent);
            if (payload.areaId) {
              updateArea(payload.areaId, payload);
            }
            break;
          case 'ambulance_batch': {
            // Batch position update — apply all at once, no alert
            const ambulances = payload.ambulances as Array<{
              ambulanceId: string;
              status: string;
              currentLocation: { lat: number; lng: number };
            }>;
            if (ambulances) {
              useResourceStore.getState().batchUpdateAmbulances(ambulances);
            }
            break;
          }
          case 'ambulance_update':
            // Individual status change — show in AlertFeed
            addAlert(sseEvent);
            break;
          case 'shelter_update':
            addAlert(sseEvent);
            if (payload.shelterId) {
              updateShelter(payload.shelterId, { status: payload.status });
            }
            break;
          case 'evacuation_order':
            addAlert(sseEvent);
            if (payload.areaId) {
              updateArea(payload.areaId, { evacuationStatus: payload.evacuationStatus });
            }
            break;
          case 'weather_update':
            if (payload.areaId) {
              updateArea(payload.areaId, payload);
            }
            break;
          case 'weather_alert':
            addAlert(sseEvent);
            if (payload.areaId) {
              updateArea(payload.areaId, payload);
            }
            break;
          case 'resource_alert':
            addAlert(sseEvent);
            useResourceStore.getState().fetchAllResources();
            break;
          case 'action_executed':
            addAlert(sseEvent);
            break;
          default:
            addAlert(sseEvent);
            break;
        }
      } catch (err) {
        console.warn('[useSSE] Failed to parse event data:', err);
      }
    },
    [addAlert, updateArea, updateShelter],
  );

  const connect = useCallback(() => {
    if (!mountedRef.current) return;

    if (esRef.current) {
      esRef.current.close();
      esRef.current = null;
    }

    try {
      const es = new EventSource(SSE_URL);
      esRef.current = es;

      es.onopen = () => {
        if (!mountedRef.current) return;
        setConnected(true);
        retryDelayRef.current = SSE_RECONNECT_BASE_DELAY;
      };

      es.onmessage = handleEvent;

      // Named event types from backend
      const namedEvents = [
        'disaster_update',
        'area_update',
        'ambulance_update',
        'ambulance_batch',
        'resource_alert',
        'recommendation',
        'alert',
        'shelter_update',
        'evacuation_order',
        'action_executed',
        'weather_update',
        'weather_alert',
      ];
      namedEvents.forEach((evt) => {
        es.addEventListener(evt, handleEvent);
      });

      es.onerror = () => {
        if (!mountedRef.current) return;
        setConnected(false);
        es.close();
        esRef.current = null;

        const delay = Math.min(
          retryDelayRef.current * 2,
          SSE_RECONNECT_MAX_DELAY,
        );
        retryDelayRef.current = delay;
        console.warn(`[useSSE] Disconnected. Reconnecting in ${delay}ms…`);

        retryTimerRef.current = setTimeout(() => {
          if (mountedRef.current) connect();
        }, delay);
      };
    } catch (err) {
      console.error('[useSSE] EventSource creation failed:', err);
    }
  }, [handleEvent]);

  useEffect(() => {
    mountedRef.current = true;
    connect();

    return () => {
      mountedRef.current = false;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
    };
  }, [connect]);

  return { connected, lastEvent };
}
