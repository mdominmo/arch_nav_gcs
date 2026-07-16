import { useEffect, useRef } from "react";
import maplibregl, { Map as MlMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import { useWaypoints } from "../../state/WaypointsContext";
import { useVehicles } from "../../state/VehiclesContext";
import { useVehicleWaypoints } from "../../state/VehicleWaypointsContext";
import { usePlanning } from "../../state/PlanningContext";
import { useTheme } from "../../state/ThemeContext";
import { osmRasterStyle } from "./mapStyle";
import { colorForVehicle } from "./vehicleColors";
import "./MapView.css";

const DEFAULT_CENTER: [number, number] = [-6.613, 52.1149]; // matches arch_nav_json_flight_plan example missions
const DEFAULT_ZOOM = 15;

const ROUTES_SOURCE_ID = "planning-routes";
// line-dasharray is not data-driven in MapLibre's style spec - two layers
// over the same source, split by the "confirmed" feature property, is the
// standard workaround for per-feature dashed-vs-solid styling.
const ROUTES_PREVIEW_LAYER_ID = "planning-routes-preview";
const ROUTES_CONFIRMED_LAYER_ID = "planning-routes-confirmed";

// Separate source/layers for per-vehicle direct-command routes (Map
// Operations' global plans and a single vehicle's own sequential mission
// are architecturally distinct - see VehicleWaypointsContext vs
// PlanningContext - kept visually consistent (same dashed/solid, same
// per-vehicle color) but never mixed into the same GeoJSON feature list.
const VEHICLE_ROUTES_SOURCE_ID = "vehicle-command-routes";
const VEHICLE_ROUTES_PREVIEW_LAYER_ID = "vehicle-command-routes-preview";
const VEHICLE_ROUTES_CONFIRMED_LAYER_ID = "vehicle-command-routes-confirmed";

// Fraction of the remaining angular gap closed per telemetry tick (~5Hz).
// Smooths marker rotation instead of snapping to each raw sample.
const HEADING_SMOOTHING = 0.35;

// Interpolates prevDeg -> targetDeg along the shorter arc (avoids spinning
// the long way around on a 359deg -> 0deg wrap).
function smoothedHeadingDeg(prevDeg: number, targetDeg: number): number {
  let diff = (targetDeg - prevDeg) % 360;
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return prevDeg + diff * HEADING_SMOOTHING;
}

function vehicleMarkerElement(isBusy: boolean, isSelected: boolean): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "map-vehicle-marker";
  if (isBusy) el.classList.add("map-vehicle-marker--busy");
  if (isSelected) el.classList.add("map-vehicle-marker--selected");
  el.textContent = "▲";
  return el;
}

function waypointMarkerElement(label: string, isSelected: boolean): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "map-waypoint-marker";
  if (isSelected) el.classList.add("map-waypoint-marker--selected");
  const labelEl = document.createElement("span");
  labelEl.className = "map-waypoint-marker__label";
  labelEl.textContent = label;
  el.appendChild(labelEl);
  return el;
}

function routeStopMarkerElement(ordinal: number, color: string): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "map-route-stop-marker";
  el.style.background = color;
  el.textContent = String(ordinal);
  return el;
}

function vehicleWaypointMarkerElement(ordinal: number, color: string): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "map-vehicle-waypoint-marker";
  el.style.background = color;
  el.textContent = String(ordinal);
  return el;
}

export function MapView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MlMap | null>(null);
  const waypointMarkersRef = useRef<Map<string, Marker>>(new Map());
  const vehicleMarkersRef = useRef<Map<string, Marker>>(new Map());
  const routeStopMarkersRef = useRef<Map<string, Marker>>(new Map());
  const vehicleHeadingRef = useRef<Map<string, number>>(new Map());
  const vehicleWaypointMarkersRef = useRef<Map<string, Marker>>(new Map());

  const { waypoints, activeTool, addWaypoint, selectedWaypointId, selectWaypoint } = useWaypoints();
  const { vehicles, vehicleIds, selectedVehicleId, selectVehicle } = useVehicles();
  const {
    waypointsByVehicle,
    dispatchedRouteByVehicle,
    armedVehicleId,
    addWaypoint: addVehicleWaypoint,
  } = useVehicleWaypoints();
  const { plans } = usePlanning();
  const { theme } = useTheme();

  // Map init (once).
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: osmRasterStyle,
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
    });
    map.addControl(new maplibregl.NavigationControl(), "top-right");
    map.on("load", () => {
      if (map.getSource(ROUTES_SOURCE_ID)) return;
      map.addSource(ROUTES_SOURCE_ID, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: ROUTES_PREVIEW_LAYER_ID,
        type: "line",
        source: ROUTES_SOURCE_ID,
        filter: ["==", ["get", "confirmed"], false],
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-width": 3, "line-color": ["get", "color"], "line-dasharray": [2, 2] },
      });
      map.addLayer({
        id: ROUTES_CONFIRMED_LAYER_ID,
        type: "line",
        source: ROUTES_SOURCE_ID,
        filter: ["==", ["get", "confirmed"], true],
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-width": 3, "line-color": ["get", "color"] },
      });

      map.addSource(VEHICLE_ROUTES_SOURCE_ID, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: VEHICLE_ROUTES_PREVIEW_LAYER_ID,
        type: "line",
        source: VEHICLE_ROUTES_SOURCE_ID,
        filter: ["==", ["get", "confirmed"], false],
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-width": 3, "line-color": ["get", "color"], "line-dasharray": [2, 2] },
      });
      map.addLayer({
        id: VEHICLE_ROUTES_CONFIRMED_LAYER_ID,
        type: "line",
        source: VEHICLE_ROUTES_SOURCE_ID,
        filter: ["==", ["get", "confirmed"], true],
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-width": 3, "line-color": ["get", "color"] },
      });
    });
    mapRef.current = map;

    // MapLibre doesn't auto-detect its container resizing when a resizable
    // panel border is dragged (no window resize event fires) - drive it
    // explicitly from a ResizeObserver on the container itself.
    const resizeObserver = new ResizeObserver(() => map.resize());
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Click-to-place-waypoint handling, re-bound whenever the callback identity
  // or active tool changes (avoids stale closures over `activeTool`).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const onClick = (e: maplibregl.MapMouseEvent) => {
      if (armedVehicleId) {
        addVehicleWaypoint(armedVehicleId, e.lngLat.lat, e.lngLat.lng);
        return;
      }
      if (activeTool !== "waypoint") return;
      addWaypoint(e.lngLat.lat, e.lngLat.lng);
    };

    map.on("click", onClick);
    return () => {
      map.off("click", onClick);
    };
  }, [activeTool, addWaypoint, armedVehicleId, addVehicleWaypoint]);

  // Sync waypoint markers.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const existing = waypointMarkersRef.current;
    const seen = new Set<string>();

    for (const wp of waypoints) {
      seen.add(wp.id);
      const isSelected = wp.id === selectedWaypointId;
      let marker = existing.get(wp.id);
      if (!marker) {
        const el = waypointMarkerElement(wp.label, isSelected);
        el.addEventListener("click", (evt) => {
          evt.stopPropagation();
          selectWaypoint(wp.id);
        });
        marker = new maplibregl.Marker({ element: el }).setLngLat([wp.longitude, wp.latitude]).addTo(map);
        existing.set(wp.id, marker);
      } else {
        marker.setLngLat([wp.longitude, wp.latitude]);
        const el = marker.getElement();
        const labelEl = el.querySelector<HTMLSpanElement>(".map-waypoint-marker__label");
        if (labelEl) labelEl.textContent = wp.label;
        el.classList.toggle("map-waypoint-marker--selected", isSelected);
      }
      // Dim (not remove) the base waypoint marker while any plan is being
      // visualized, so route-stop badges are the primary read; it stays
      // editable/visible if a preview is discarded.
      marker.getElement().classList.toggle("map-waypoint-marker--planned", plans.length > 0);
    }

    for (const [id, marker] of existing) {
      if (!seen.has(id)) {
        marker.remove();
        existing.delete(id);
      }
    }
  }, [waypoints, selectedWaypointId, selectWaypoint, plans]);

  // Sync vehicle markers.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const existing = vehicleMarkersRef.current;
    const seen = new Set<string>();

    for (const id of vehicleIds) {
      const v = vehicles[id];
      if (!v?.telemetry) continue;
      seen.add(id);
      const isSelected = id === selectedVehicleId;

      const targetDeg = (v.telemetry.heading_rad * 180) / Math.PI;
      const prevDeg = vehicleHeadingRef.current.get(id);
      const smoothedDeg = prevDeg === undefined ? targetDeg : smoothedHeadingDeg(prevDeg, targetDeg);
      vehicleHeadingRef.current.set(id, smoothedDeg);

      let marker = existing.get(id);
      if (!marker) {
        const el = vehicleMarkerElement(v.isBusy, isSelected);
        el.addEventListener("click", (evt) => {
          evt.stopPropagation();
          selectVehicle(id);
        });
        marker = new maplibregl.Marker({ element: el, rotationAlignment: "map" })
          .setLngLat([v.telemetry.longitude, v.telemetry.latitude])
          .setRotation(smoothedDeg)
          .addTo(map);
        existing.set(id, marker);
      } else {
        marker.setLngLat([v.telemetry.longitude, v.telemetry.latitude]);
        marker.setRotation(smoothedDeg);
        const el = marker.getElement();
        el.classList.toggle("map-vehicle-marker--busy", v.isBusy);
        el.classList.toggle("map-vehicle-marker--selected", isSelected);
      }
    }

    for (const [id, marker] of existing) {
      if (!seen.has(id)) {
        marker.remove();
        existing.delete(id);
        vehicleHeadingRef.current.delete(id);
      }
    }
  }, [vehicles, vehicleIds, selectedVehicleId, selectVehicle]);

  // Sync route lines + ordinal stop markers from every PlanInstance at once
  // (see PlanningContext) - multiple plans (e.g. a confirmed mission plus a
  // fresh preview for the remaining drones) are drawn simultaneously, each
  // in its own vehicle-color. A confirmed plan's stops already reached
  // (order < currentWaypointIndex) are dropped so the traveled segment and
  // its ordinal badge progressively disappear - unconfirmed previews are
  // never pruned, there's no real mission running yet to have progress on.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const source = map.getSource(ROUTES_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    const existing = routeStopMarkersRef.current;
    const seen = new Set<string>();

    const features = plans.flatMap((plan) =>
      plan.proposal.routes.map((route) => {
        const color = colorForVehicle(route.vehicle_id, theme);
        const orderedStops = [...route.stops].sort((a, b) => a.order - b.order);
        const currentWaypointIndex = vehicles[route.vehicle_id]?.currentWaypointIndex ?? null;
        const visibleStops =
          plan.confirmed && currentWaypointIndex !== null
            ? orderedStops.filter((stop) => stop.order >= currentWaypointIndex)
            : orderedStops;
        const visibleSet = new Set(visibleStops);

        for (const stop of orderedStops) {
          const key = `${plan.proposalId}:${route.vehicle_id}:${stop.task_label}`;
          if (!visibleSet.has(stop)) {
            const marker = existing.get(key);
            if (marker) {
              marker.remove();
              existing.delete(key);
            }
            continue;
          }
          seen.add(key);
          let marker = existing.get(key);
          if (!marker) {
            const el = routeStopMarkerElement(stop.order + 1, color);
            marker = new maplibregl.Marker({ element: el })
              .setLngLat([stop.waypoint.longitude, stop.waypoint.latitude])
              .addTo(map);
            existing.set(key, marker);
          } else {
            marker.setLngLat([stop.waypoint.longitude, stop.waypoint.latitude]);
            const el = marker.getElement();
            el.textContent = String(stop.order + 1);
            el.style.background = color;
          }
        }

        const vehicleTelemetry = vehicles[route.vehicle_id]?.telemetry;
        const stopCoords = visibleStops.map((stop) => [stop.waypoint.longitude, stop.waypoint.latitude]);
        // Prepend the vehicle's own position regardless of confirmed status -
        // a preview route needs this just as much as a confirmed one, since
        // single-stop Hungarian routes would otherwise be a 1-point
        // "line" (dropped below by the >= 2 coordinate filter) and never
        // show which vehicle is paired with which waypoint before commanding.
        const lineCoords = vehicleTelemetry
          ? [[vehicleTelemetry.longitude, vehicleTelemetry.latitude], ...stopCoords]
          : stopCoords;

        return {
          type: "Feature" as const,
          properties: { color, confirmed: plan.confirmed, proposalId: plan.proposalId, vehicleId: route.vehicle_id },
          geometry: {
            type: "LineString" as const,
            coordinates: lineCoords,
          },
        };
      })
    );
    const validFeatures = features.filter((f) => f.geometry.coordinates.length >= 2);
    source?.setData({ type: "FeatureCollection", features: validFeatures });

    for (const [key, marker] of existing) {
      if (!seen.has(key)) {
        marker.remove();
        existing.delete(key);
      }
    }
  }, [plans, vehicles, theme]);

  // Sync per-vehicle direct-command waypoint markers + route line, for
  // every vehicle that has any (not just the selected one) - persistent,
  // same as global waypoint markers not being hidden on deselect. A
  // vehicle has at most one of {in-progress list, dispatched route} at a
  // time (dispatching freezes and clears the in-progress list), so there's
  // no overlap to reconcile between the two sources below.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const source = map.getSource(VEHICLE_ROUTES_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    const existing = vehicleWaypointMarkersRef.current;
    const seen = new Set<string>();
    const features = [];

    const vehicleIdsWithWaypoints = new Set([
      ...Object.keys(waypointsByVehicle),
      ...Object.keys(dispatchedRouteByVehicle),
    ]);

    for (const vId of vehicleIdsWithWaypoints) {
      const color = colorForVehicle(vId, theme);
      const dispatched = dispatchedRouteByVehicle[vId];

      if (dispatched) {
        const currentWaypointIndex = vehicles[vId]?.currentWaypointIndex ?? null;
        const visibleStops =
          currentWaypointIndex !== null
            ? dispatched.waypoints.slice(currentWaypointIndex)
            : dispatched.waypoints;
        const visibleSet = new Set(visibleStops);

        dispatched.waypoints.forEach((wp, index) => {
          const key = `${vId}:${wp.id}`;
          if (!visibleSet.has(wp)) {
            const marker = existing.get(key);
            if (marker) {
              marker.remove();
              existing.delete(key);
            }
            return;
          }
          seen.add(key);
          let marker = existing.get(key);
          if (!marker) {
            const el = vehicleWaypointMarkerElement(index + 1, color);
            marker = new maplibregl.Marker({ element: el }).setLngLat([wp.longitude, wp.latitude]).addTo(map);
            existing.set(key, marker);
          } else {
            marker.setLngLat([wp.longitude, wp.latitude]);
            const el = marker.getElement();
            el.textContent = String(index + 1);
            el.style.background = color;
          }
        });

        const vehicleTelemetry = vehicles[vId]?.telemetry;
        const stopCoords = visibleStops.map((wp) => [wp.longitude, wp.latitude]);
        const lineCoords = vehicleTelemetry
          ? [[vehicleTelemetry.longitude, vehicleTelemetry.latitude], ...stopCoords]
          : stopCoords;
        if (lineCoords.length >= 2) {
          features.push({
            type: "Feature" as const,
            properties: { color, confirmed: true, vehicleId: vId },
            geometry: { type: "LineString" as const, coordinates: lineCoords },
          });
        }
      } else {
        const inProgress = waypointsByVehicle[vId] ?? [];
        inProgress.forEach((wp, index) => {
          const key = `${vId}:${wp.id}`;
          seen.add(key);
          let marker = existing.get(key);
          if (!marker) {
            const el = vehicleWaypointMarkerElement(index + 1, color);
            marker = new maplibregl.Marker({ element: el }).setLngLat([wp.longitude, wp.latitude]).addTo(map);
            existing.set(key, marker);
          } else {
            marker.setLngLat([wp.longitude, wp.latitude]);
            const el = marker.getElement();
            el.textContent = String(index + 1);
            el.style.background = color;
          }
        });

        if (inProgress.length >= 2) {
          features.push({
            type: "Feature" as const,
            properties: { color, confirmed: false, vehicleId: vId },
            geometry: {
              type: "LineString" as const,
              coordinates: inProgress.map((wp) => [wp.longitude, wp.latitude]),
            },
          });
        }
      }
    }

    source?.setData({ type: "FeatureCollection", features });

    for (const [key, marker] of existing) {
      if (!seen.has(key)) {
        marker.remove();
        existing.delete(key);
      }
    }
  }, [waypointsByVehicle, dispatchedRouteByVehicle, vehicles, theme]);

  return <div ref={containerRef} className="map-view" />;
}
