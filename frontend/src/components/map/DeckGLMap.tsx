'use client';

import { useCallback, useState, useMemo, useEffect, useRef } from 'react';
import DeckGL from '@deck.gl/react';
import { GeoJsonLayer, ScatterplotLayer, PathLayer, IconLayer, TextLayer } from '@deck.gl/layers';
import type { PathLayerProps, GeoJsonLayerProps } from '@deck.gl/layers';
import { Map as MapLibreMap } from 'react-map-gl/maplibre';
import type { PickingInfo, MapViewState, Layer } from '@deck.gl/core';
import { PathStyleExtension } from '@deck.gl/extensions';
import type { PathStyleExtensionProps } from '@deck.gl/extensions';
import 'maplibre-gl/dist/maplibre-gl.css';

import { INITIAL_VIEW_STATE } from '@/lib/constants';
import { useUIStore } from '@/stores/uiStore';
import { useDisasterStore } from '@/stores/disasterStore';
import { useResourceStore } from '@/stores/resourceStore';
import type { Area, Shelter, Hospital, FireStation, Ambulance, CCTVCamera, EvacuationRoute } from '@/lib/types';
import MapTooltip from './MapTooltip';
import ResourceActionPopup from './ResourceActionPopup';
import CameraFeedViewer from './CameraFeedViewer';

const MAP_STYLE =
  'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

// --- Color palette ---
const FLOOD_RISK_COLORS: Record<string, [number, number, number, number]> = {
  CRITICAL: [220, 40, 40, 140],
  HIGH:     [230, 120, 0, 120],
  MEDIUM:   [200, 180, 40, 90],
  LOW:      [40, 160, 90, 70],
};

/** Continuous water-level → color gradient for choropleth flood heatmap. */
function waterLevelColor(wl: number): [number, number, number, number] {
  // 0→blue  3→cyan  6→yellow  9→orange  12+→red
  const t = Math.min(wl / 12, 1); // normalize 0-12+
  const stops: [number, number, number, number][] = [
    [30, 100, 200, 160],  // 0  - deep blue
    [30, 180, 220, 170],  // 3  - cyan
    [120, 220, 80, 170],  // 6  - green-yellow
    [250, 200, 50, 180],  // 9  - yellow-orange
    [220, 50, 30, 200],   // 12 - red
  ];
  const idx = t * (stops.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.min(lo + 1, stops.length - 1);
  const f = idx - lo;
  return [
    Math.round(stops[lo][0] + (stops[hi][0] - stops[lo][0]) * f),
    Math.round(stops[lo][1] + (stops[hi][1] - stops[lo][1]) * f),
    Math.round(stops[lo][2] + (stops[hi][2] - stops[lo][2]) * f),
    Math.round(stops[lo][3] + (stops[hi][3] - stops[lo][3]) * f),
  ];
}

const ROUTE_COLORS: Record<string, [number, number, number, number]> = {
  OPEN:    [80, 220, 140, 200],
  FLOODED: [220, 60, 60, 200],
  BLOCKED: [90, 95, 110, 120],
};

type DashedPathLayerProps<D> = PathLayerProps<D> & PathStyleExtensionProps<D>;

type ShelterCluster = { name: string; count: number; lat: number; lng: number };

type HoverInfo = {
  x: number;
  y: number;
  object: Area | Shelter | Hospital | FireStation | Ambulance | CCTVCamera | EvacuationRoute | null;
  layer: string;
} | null;

export default function DeckGLMap() {
  const [viewState, setViewState] = useState<MapViewState>(INITIAL_VIEW_STATE as MapViewState);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo>(null);
  const [glReady, setGlReady] = useState(false);
  const [resourcePopup, setResourcePopup] = useState<{
    x: number;
    y: number;
    resource: any;
    resourceType: 'ambulance' | 'shelter';
  } | null>(null);

  // Slow animation tick (~4fps is enough for pulse effects, not 60fps)
  const [tick, setTick] = useState(0);
  const rafRef = useRef<number | null>(null);
  const lastRef = useRef(0);

  const layers = useUIStore((s) => s.layers);
  const areas = useDisasterStore((s) => s.areas);
  const selectArea = useDisasterStore((s) => s.selectArea);

  const shelters = useResourceStore((s) => s.shelters);
  const hospitals = useResourceStore((s) => s.hospitals);
  const fireStations = useResourceStore((s) => s.fireStations);
  const ambulances = useResourceStore((s) => s.ambulances);
  const cameras = useResourceStore((s) => s.cameras);
  const evacuationRoutes = useResourceStore((s) => s.evacuationRoutes);
  const fetchEvacuationRoutes = useResourceStore((s) => s.fetchEvacuationRoutes);

  const selectedCamera = useUIStore((s) => s.selectedCamera);
  const selectCamera = useUIStore((s) => s.selectCamera);

  // Wait one frame for WebGL device to initialize before creating layers
  useEffect(() => {
    const id = requestAnimationFrame(() => setGlReady(true));
    return () => cancelAnimationFrame(id);
  }, []);

  // Throttled animation loop (~1 update per second — enough for pulse effects)
  useEffect(() => {
    const loop = (ts: number) => {
      if (ts - lastRef.current > 1000) {
        lastRef.current = ts;
        setTick((t) => t + 1);
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => { if (rafRef.current !== null) cancelAnimationFrame(rafRef.current); };
  }, []);

  useEffect(() => {
    if (layers.evacuationPaths) fetchEvacuationRoutes();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers.evacuationPaths]);

  const areaGeoJson = useMemo(() => {
    const features = areas
      .filter((a) => a.boundary)
      .map((a) => {
        let geometry;
        try { geometry = JSON.parse(a.boundary as string); } catch { return null; }
        return { type: 'Feature' as const, geometry, properties: { ...a } };
      })
      .filter((f): f is NonNullable<typeof f> => f !== null);
    return { type: 'FeatureCollection' as const, features } as GeoJSON.FeatureCollection;
  }, [areas]);

  // --- Shelter clustering by zoom level ---
  const districtClusters = useMemo((): ShelterCluster[] => {
    const map = new Map<string, { count: number; totalLat: number; totalLng: number }>();
    shelters.forEach((s) => {
      const key = s.district || '기타';
      const entry = map.get(key) || { count: 0, totalLat: 0, totalLng: 0 };
      entry.count++;
      entry.totalLat += s.location.lat;
      entry.totalLng += s.location.lng;
      map.set(key, entry);
    });
    return Array.from(map.entries()).map(([name, v]) => ({
      name, count: v.count, lat: v.totalLat / v.count, lng: v.totalLng / v.count,
    }));
  }, [shelters]);

  const dongClusters = useMemo((): ShelterCluster[] => {
    const map = new Map<string, { count: number; totalLat: number; totalLng: number; dong: string }>();
    shelters.forEach((s) => {
      const dong = s.dong || '기타';
      const district = s.district || '기타';
      const key = `${district}-${dong}`;
      const entry = map.get(key) || { count: 0, totalLat: 0, totalLng: 0, dong };
      entry.count++;
      entry.totalLat += s.location.lat;
      entry.totalLng += s.location.lng;
      map.set(key, entry);
    });
    return Array.from(map.entries()).map(([, v]) => ({
      name: v.dong, count: v.count, lat: v.totalLat / v.count, lng: v.totalLng / v.count,
    }));
  }, [shelters]);

  const zoomLevel = Math.floor(viewState.zoom);

  const onHover = useCallback((info: PickingInfo) => {
    if (info.object) {
      setHoverInfo({ x: info.x, y: info.y, object: info.object as any, layer: info.layer?.id ?? '' });
    } else {
      setHoverInfo(null);
    }
  }, []);

  const onClick = useCallback(
    (info: PickingInfo) => {
      if (!info.object) {
        setResourcePopup(null);
        return;
      }
      const layerId = info.layer?.id ?? '';
      if (layerId === 'affected-areas' || layerId === 'area-fallback') {
        setResourcePopup(null);
        const props = (info.object as any).properties ?? info.object;
        const area = areas.find((a) => a.areaId === props.areaId);
        if (area) selectArea(area);
      } else if (layerId === 'cameras') {
        setResourcePopup(null);
        selectCamera(info.object as CCTVCamera);
      } else if (layerId === 'ambulances') {
        setResourcePopup({ x: info.x, y: info.y, resource: info.object, resourceType: 'ambulance' });
      } else if (layerId === 'shelters') {
        setResourcePopup({ x: info.x, y: info.y, resource: info.object, resourceType: 'shelter' });
      } else {
        setResourcePopup(null);
      }
    },
    [areas, selectArea, selectCamera],
  );

  // --- Static layers: rebuilt only when data changes, NOT on tick ---
  const staticLayers = useMemo((): Layer[] => {
    if (!glReady) return [];
    const result: Layer[] = [];

    const heatmapMode = layers.floodHeatmap;
    const extrude = layers.affectedAreas && !heatmapMode;

    // === 1. Area polygons ===
    if (layers.affectedAreas || heatmapMode) {
      if (areaGeoJson.features.length > 0) {
        const props: GeoJsonLayerProps<any> = {
          id: 'affected-areas',
          data: areaGeoJson,
          filled: true,
          stroked: true,
          extruded: extrude,
          wireframe: extrude,
          getElevation: extrude
            ? (f: GeoJSON.Feature) => {
                const wl = ((f as any).properties?.waterLevel ?? 0) as number;
                return wl * 8;
              }
            : 0,
          getFillColor: heatmapMode
            ? (f: GeoJSON.Feature) => {
                const wl = ((f as any).properties?.waterLevel ?? 0) as number;
                return waterLevelColor(wl);
              }
            : (f: GeoJSON.Feature) => {
                const risk = ((f as any).properties?.floodRisk ?? 'LOW') as string;
                return FLOOD_RISK_COLORS[risk] ?? FLOOD_RISK_COLORS.LOW;
              },
          getLineColor: heatmapMode
            ? [255, 255, 255, 100] as [number, number, number, number]
            : [255, 255, 255, 60] as [number, number, number, number],
          getLineWidth: heatmapMode ? 2 : 1,
          lineWidthMinPixels: 1,
          ...(extrude ? { material: { ambient: 0.4, diffuse: 0.6, shininess: 20 } } : {}),
          pickable: true,
          onHover,
          onClick,
          updateTriggers: {
            getFillColor: [heatmapMode, areas],
          },
        };
        result.push(new GeoJsonLayer(props) as unknown as Layer);
      } else if (layers.affectedAreas) {
        result.push(
          new ScatterplotLayer<Area>({
            id: 'area-fallback',
            data: areas.filter((a) => a.location),
            getPosition: (a) => [a.location!.lng, a.location!.lat],
            getRadius: 1000,
            getFillColor: (a) => heatmapMode
              ? waterLevelColor(a.waterLevel)
              : (FLOOD_RISK_COLORS[a.floodRisk] ?? FLOOD_RISK_COLORS.LOW),
            radiusUnits: 'meters',
            pickable: true,
            onHover,
            onClick,
            updateTriggers: { getFillColor: [heatmapMode, areas] },
          }) as unknown as Layer,
        );
      }
    }

    // === 2. Evacuation routes (static parts) ===
    if (layers.evacuationPaths && evacuationRoutes.length > 0) {
      const getPath = (r: EvacuationRoute): [number, number][] => {
        if (r.geometry && r.geometry.length > 0) return r.geometry;
        return [
          [r.fromArea.location.lng, r.fromArea.location.lat],
          [r.toFacility.location.lng, r.toFacility.location.lat],
        ];
      };

      result.push(
        new PathLayer<EvacuationRoute>({
          id: 'evac-glow',
          data: evacuationRoutes,
          getPath,
          getColor: (r) => {
            const c = ROUTE_COLORS[r.routeStatus] ?? ROUTE_COLORS.OPEN;
            return [c[0], c[1], c[2], 35] as [number, number, number, number];
          },
          getWidth: 6,
          widthUnits: 'pixels',
          widthMinPixels: 3,
          jointRounded: true,
          capRounded: true,
          pickable: false,
        }) as unknown as Layer,
      );

      const open = evacuationRoutes.filter((r) => r.routeStatus === 'OPEN');
      if (open.length > 0) {
        result.push(
          new PathLayer<EvacuationRoute>({
            id: 'evac-open',
            data: open,
            getPath,
            getColor: ROUTE_COLORS.OPEN,
            getWidth: 2,
            widthUnits: 'pixels',
            widthMinPixels: 1,
            jointRounded: true,
            capRounded: true,
            getDashArray: [10, 4] as [number, number],
            extensions: [new PathStyleExtension({ dash: true })],
            pickable: true,
            onHover,
          } as DashedPathLayerProps<EvacuationRoute>) as unknown as Layer,
        );
      }

      const blocked = evacuationRoutes.filter((r) => r.routeStatus === 'BLOCKED');
      if (blocked.length > 0) {
        result.push(
          new PathLayer<EvacuationRoute>({
            id: 'evac-blocked',
            data: blocked,
            getPath,
            getColor: ROUTE_COLORS.BLOCKED,
            getWidth: 1.5,
            widthUnits: 'pixels',
            widthMinPixels: 1,
            jointRounded: true,
            capRounded: true,
            getDashArray: [4, 6] as [number, number],
            extensions: [new PathStyleExtension({ dash: true })],
            pickable: true,
            onHover,
          } as DashedPathLayerProps<EvacuationRoute>) as unknown as Layer,
        );
      }
    }

    // === 3. Resource icons (individually togglable) ===
    {
      const extr = layers.affectedAreas && !layers.floodHeatmap;
      const ICON_Z = extr ? 1500 : 100;
      const iconDefaults = {
        sizeUnits: 'pixels' as const,
        sizeMinPixels: 24,
        sizeMaxPixels: 48,
        getSize: 36,
        pickable: true,
        onHover,
      };

      if (layers.shelters && shelters.length > 0) {
        const zoom = viewState.zoom;

        if (zoom < 12) {
          // District-level clusters
          result.push(
            new ScatterplotLayer<ShelterCluster>({
              id: 'shelter-district-circles',
              data: districtClusters,
              getPosition: (d) => [d.lng, d.lat, ICON_Z],
              getRadius: (d) => Math.min(24 + Math.sqrt(d.count) * 2.5, 64),
              getFillColor: [76, 175, 80, 160],
              radiusUnits: 'pixels',
              pickable: true,
              onHover,
            }) as unknown as Layer,
          );
          result.push(
            new TextLayer<ShelterCluster>({
              id: 'shelter-district-counts',
              data: districtClusters,
              getPosition: (d) => [d.lng, d.lat, ICON_Z],
              getText: (d) => String(d.count),
              getSize: 20,
              getColor: [255, 255, 255, 255],
              getTextAnchor: 'middle',
              getAlignmentBaseline: 'center',
              getPixelOffset: [0, -6],
              fontFamily: 'Arial, sans-serif',
              billboard: true,
              pickable: false,
            }) as unknown as Layer,
          );
          result.push(
            new TextLayer<ShelterCluster>({
              id: 'shelter-district-names',
              data: districtClusters,
              getPosition: (d) => [d.lng, d.lat, ICON_Z],
              getText: (d) => d.name,
              getSize: 11,
              getColor: [255, 255, 255, 200],
              getTextAnchor: 'middle',
              getAlignmentBaseline: 'center',
              getPixelOffset: [0, 14],
              fontFamily: 'Arial, sans-serif',
              billboard: true,
              pickable: false,
            }) as unknown as Layer,
          );
        } else if (zoom < 14) {
          // Dong-level clusters
          result.push(
            new ScatterplotLayer<ShelterCluster>({
              id: 'shelter-dong-circles',
              data: dongClusters,
              getPosition: (d) => [d.lng, d.lat, ICON_Z],
              getRadius: (d) => Math.min(18 + Math.sqrt(d.count) * 3, 54),
              getFillColor: [76, 175, 80, 140],
              radiusUnits: 'pixels',
              pickable: true,
              onHover,
            }) as unknown as Layer,
          );
          result.push(
            new TextLayer<ShelterCluster>({
              id: 'shelter-dong-counts',
              data: dongClusters,
              getPosition: (d) => [d.lng, d.lat, ICON_Z],
              getText: (d) => String(d.count),
              getSize: 16,
              getColor: [255, 255, 255, 255],
              getTextAnchor: 'middle',
              getAlignmentBaseline: 'center',
              getPixelOffset: [0, -5],
              fontFamily: 'Arial, sans-serif',
              billboard: true,
              pickable: false,
            }) as unknown as Layer,
          );
          result.push(
            new TextLayer<ShelterCluster>({
              id: 'shelter-dong-names',
              data: dongClusters,
              getPosition: (d) => [d.lng, d.lat, ICON_Z],
              getText: (d) => d.name,
              getSize: 10,
              getColor: [255, 255, 255, 200],
              getTextAnchor: 'middle',
              getAlignmentBaseline: 'center',
              getPixelOffset: [0, 12],
              fontFamily: 'Arial, sans-serif',
              billboard: true,
              pickable: false,
            }) as unknown as Layer,
          );
        } else {
          // Individual shelter icons
          result.push(
            new IconLayer<Shelter>({
              id: 'shelters',
              data: shelters,
              getPosition: (s) => [s.location.lng, s.location.lat, ICON_Z],
              getIcon: () => ({ url: '/icons/shelter.svg', width: 48, height: 48 }),
              onClick,
              ...iconDefaults,
            }) as unknown as Layer,
          );
        }
      }

      if (layers.hospitals && hospitals.length > 0) {
        result.push(
          new IconLayer<Hospital>({
            id: 'hospitals',
            data: hospitals,
            getPosition: (h) => [h.location.lng, h.location.lat, ICON_Z],
            getIcon: () => ({ url: '/icons/hospital.svg', width: 48, height: 48 }),
            ...iconDefaults,
          }) as unknown as Layer,
        );
      }

      if (layers.fireStations && fireStations.length > 0) {
        result.push(
          new IconLayer<FireStation>({
            id: 'fire-stations',
            data: fireStations,
            getPosition: (f) => [f.location.lng, f.location.lat, ICON_Z],
            getIcon: () => ({ url: '/icons/fire-station.svg', width: 48, height: 48 }),
            ...iconDefaults,
          }) as unknown as Layer,
        );
      }

      if (layers.ambulances && ambulances.length > 0) {
        result.push(
          new IconLayer<Ambulance>({
            id: 'ambulances',
            data: ambulances,
            getPosition: (a) => [a.currentLocation.lng, a.currentLocation.lat, ICON_Z],
            getIcon: () => ({ url: '/icons/ambulance.svg', width: 48, height: 48 }),
            transitions: { getPosition: 3000 },
            onClick,
            ...iconDefaults,
          }) as unknown as Layer,
        );
      }

      if (layers.cameras && cameras.length > 0) {
        result.push(
          new IconLayer<CCTVCamera>({
            id: 'cameras',
            data: cameras,
            getPosition: (c) => [c.location.lng, c.location.lat, ICON_Z],
            getIcon: (c) => ({
              url: c.status === 'ONLINE'
                ? '/icons/cctv.svg'
                : c.status === 'MAINTENANCE'
                ? '/icons/cctv-maintenance.svg'
                : '/icons/cctv-offline.svg',
              width: 48,
              height: 48,
            }),
            onClick,
            ...iconDefaults,
          }) as unknown as Layer,
        );
      }
    }

    return result;
  }, [
    glReady, layers, areaGeoJson, areas, shelters, hospitals,
    fireStations, ambulances, cameras, evacuationRoutes, onHover, onClick,
    zoomLevel, districtClusters, dongClusters,
  ]);

  // --- Animated layers: rebuilt on tick (~1fps), only pulse + flooded routes ---
  const animatedLayers = useMemo((): Layer[] => {
    if (!glReady) return [];
    const result: Layer[] = [];
    const pulse = Math.sin(tick * 0.6);

    // Flooded evacuation routes with pulsing opacity
    if (layers.evacuationPaths && evacuationRoutes.length > 0) {
      const flooded = evacuationRoutes.filter((r) => r.routeStatus === 'FLOODED');
      if (flooded.length > 0) {
        const getPath = (r: EvacuationRoute): [number, number][] => {
          if (r.geometry && r.geometry.length > 0) return r.geometry;
          return [
            [r.fromArea.location.lng, r.fromArea.location.lat],
            [r.toFacility.location.lng, r.toFacility.location.lat],
          ];
        };
        const alpha = Math.floor(140 + Math.abs(pulse) * 60);
        result.push(
          new PathLayer<EvacuationRoute>({
            id: 'evac-flooded',
            data: flooded,
            getPath,
            getColor: [220, 60, 60, alpha] as [number, number, number, number],
            getWidth: 2.5,
            widthUnits: 'pixels',
            widthMinPixels: 1,
            jointRounded: true,
            capRounded: true,
            getDashArray: [6, 4] as [number, number],
            extensions: [new PathStyleExtension({ dash: true })],
            pickable: true,
            onHover,
          } as DashedPathLayerProps<EvacuationRoute>) as unknown as Layer,
        );
      }
    }

    // Critical area pulse rings
    if (layers.affectedAreas) {
      const critical = areas.filter(
        (a) => a.location && (a.floodRisk === 'CRITICAL' || a.floodRisk === 'HIGH'),
      );
      if (critical.length > 0) {
        const r = 600 + pulse * 200;
        const alpha = Math.floor(20 + Math.abs(pulse) * 40);
        result.push(
          new ScatterplotLayer<Area>({
            id: 'risk-pulse',
            data: critical,
            getPosition: (a) => [a.location!.lng, a.location!.lat],
            getRadius: r,
            getFillColor: (a) => {
              const c = FLOOD_RISK_COLORS[a.floodRisk] ?? FLOOD_RISK_COLORS.CRITICAL;
              return [c[0], c[1], c[2], alpha] as [number, number, number, number];
            },
            radiusUnits: 'meters',
            stroked: false,
            pickable: false,
          }) as unknown as Layer,
        );
      }
    }

    return result;
  }, [glReady, tick, layers.evacuationPaths, layers.affectedAreas, evacuationRoutes, areas, onHover]);

  // Combine static + animated
  const deckLayers = useMemo(
    () => [...staticLayers, ...animatedLayers],
    [staticLayers, animatedLayers],
  );

  return (
    <div className="relative w-full h-full">
      <DeckGL
        viewState={viewState}
        onViewStateChange={({ viewState: vs }) => setViewState(vs as MapViewState)}
        controller={true}
        layers={deckLayers}
        style={{ position: 'absolute', inset: '0' }}
      >
        <MapLibreMap mapStyle={MAP_STYLE} />
      </DeckGL>

      {hoverInfo && hoverInfo.object && (
        <MapTooltip
          x={hoverInfo.x}
          y={hoverInfo.y}
          object={hoverInfo.object}
          layer={hoverInfo.layer}
        />
      )}

      {resourcePopup && (
        <ResourceActionPopup
          x={resourcePopup.x}
          y={resourcePopup.y}
          resource={resourcePopup.resource}
          resourceType={resourcePopup.resourceType}
          onClose={() => setResourcePopup(null)}
        />
      )}

      {selectedCamera && (
        <CameraFeedViewer
          camera={selectedCamera}
          onClose={() => selectCamera(null)}
        />
      )}
    </div>
  );
}
