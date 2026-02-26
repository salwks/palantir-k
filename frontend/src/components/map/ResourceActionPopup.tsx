'use client';

import { useState } from 'react';
import type { Ambulance, Shelter } from '@/lib/types';
import { updateShelterStatus, dispatchAmbulance } from '@/lib/api';
import { useResourceStore } from '@/stores/resourceStore';
import { useDisasterStore } from '@/stores/disasterStore';

interface ResourceActionPopupProps {
  x: number;
  y: number;
  resource: Ambulance | Shelter;
  resourceType: 'ambulance' | 'shelter';
  onClose: () => void;
}

export default function ResourceActionPopup({
  x,
  y,
  resource,
  resourceType,
  onClose,
}: ResourceActionPopupProps) {
  const [loading, setLoading] = useState(false);
  const updateAmbulanceInStore = useResourceStore((s) => s.updateAmbulance);
  const updateShelterInStore = useResourceStore((s) => s.updateShelter);
  const selectedArea = useDisasterStore((s) => s.selectedArea);

  async function handleAmbulanceReturn() {
    const amb = resource as Ambulance;
    setLoading(true);
    try {
      await fetch(
        `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000'}/api/v1/resources/ambulances/${amb.ambulanceId}/status`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'RETURNING' }),
        },
      );
      updateAmbulanceInStore(amb.ambulanceId, { status: 'RETURNING' });
      onClose();
    } catch (err) {
      console.error('[ResourceActionPopup] return error:', err);
    } finally {
      setLoading(false);
    }
  }

  async function handleAmbulanceDispatch() {
    const amb = resource as Ambulance;
    if (!selectedArea) return;
    setLoading(true);
    try {
      await dispatchAmbulance(amb.ambulanceId, selectedArea.areaId, `${selectedArea.name} 출동`);
      updateAmbulanceInStore(amb.ambulanceId, { status: 'DISPATCHED' });
      onClose();
    } catch (err) {
      console.error('[ResourceActionPopup] dispatch error:', err);
    } finally {
      setLoading(false);
    }
  }

  async function handleShelterStatus(newStatus: 'OPEN' | 'CLOSED' | 'FULL') {
    const shelter = resource as Shelter;
    setLoading(true);
    try {
      await updateShelterStatus(shelter.shelterId, newStatus);
      updateShelterInStore(shelter.shelterId, { status: newStatus });
      onClose();
    } catch (err) {
      console.error('[ResourceActionPopup] shelter status error:', err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="absolute z-50 bg-gray-900 border border-gray-600 rounded-lg shadow-xl p-2 min-w-[140px]"
      style={{ left: x, top: y, transform: 'translate(-50%, -100%) translateY(-8px)' }}
    >
      {resourceType === 'ambulance' && (
        <>
          <p className="text-xs text-gray-400 font-medium px-1 pb-1 border-b border-gray-700 mb-1">
            {(resource as Ambulance).callSign}
          </p>
          {(resource as Ambulance).status !== 'AVAILABLE' && (
            <button
              onClick={handleAmbulanceReturn}
              disabled={loading}
              className="w-full text-left text-xs px-2 py-1.5 rounded hover:bg-gray-700 text-gray-200 transition-colors disabled:opacity-50"
            >
              기지 복귀
            </button>
          )}
          {(resource as Ambulance).status === 'AVAILABLE' && selectedArea && (
            <button
              onClick={handleAmbulanceDispatch}
              disabled={loading}
              className="w-full text-left text-xs px-2 py-1.5 rounded hover:bg-orange-900/50 text-orange-300 transition-colors disabled:opacity-50"
            >
              {selectedArea.name}에 파견
            </button>
          )}
        </>
      )}

      {resourceType === 'shelter' && (
        <>
          <p className="text-xs text-gray-400 font-medium px-1 pb-1 border-b border-gray-700 mb-1 truncate max-w-[160px]">
            {(resource as Shelter).name}
          </p>
          {['OPEN', 'CLOSED', 'FULL'].map((st) => {
            const current = (resource as Shelter).status === st;
            const colors: Record<string, string> = {
              OPEN: 'text-green-300 hover:bg-green-900/50',
              CLOSED: 'text-gray-300 hover:bg-gray-700',
              FULL: 'text-orange-300 hover:bg-orange-900/50',
            };
            const labels: Record<string, string> = { OPEN: '개방', CLOSED: '폐쇄', FULL: '만실' };
            return (
              <button
                key={st}
                onClick={() => handleShelterStatus(st as any)}
                disabled={loading || current}
                className={`w-full text-left text-xs px-2 py-1.5 rounded transition-colors disabled:opacity-50 ${
                  current ? 'bg-gray-700/50 text-gray-500' : colors[st]
                }`}
              >
                {labels[st]} {current && '(현재)'}
              </button>
            );
          })}
        </>
      )}

      <button
        onClick={onClose}
        className="w-full text-left text-xs px-2 py-1 rounded hover:bg-gray-700 text-gray-500 mt-1 transition-colors"
      >
        닫기
      </button>
    </div>
  );
}
