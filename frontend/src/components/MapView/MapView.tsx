import { useEffect, useRef } from "react";
import maplibregl, { Map as MlMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import { useWaypoints } from "../../state/WaypointsContext";
import { useVehicles } from "../../state/VehiclesContext";
import { osmRasterStyle } from "./mapStyle";
import "./MapView.css";

const DEFAULT_CENTER: [number, number] = [-6.613, 52.1149]; // matches arch_nav_json_flight_plan example missions
const DEFAULT_ZOOM = 15;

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

export function MapView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MlMap | null>(null);
  const waypointMarkersRef = useRef<Map<string, Marker>>(new Map());
  const vehicleMarkersRef = useRef<Map<string, Marker>>(new Map());

  const { waypoints, activeTool, addWaypoint, selectedWaypointId, selectWaypoint } = useWaypoints();
  const { vehicles, vehicleIds, selectedVehicleId, selectVehicle } = useVehicles();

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
    mapRef.current = map;

    return () => {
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
      if (activeTool !== "waypoint") return;
      addWaypoint(e.lngLat.lat, e.lngLat.lng);
    };

    map.on("click", onClick);
    return () => {
      map.off("click", onClick);
    };
  }, [activeTool, addWaypoint]);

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
    }

    for (const [id, marker] of existing) {
      if (!seen.has(id)) {
        marker.remove();
        existing.delete(id);
      }
    }
  }, [waypoints, selectedWaypointId, selectWaypoint]);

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
      let marker = existing.get(id);
      if (!marker) {
        const el = vehicleMarkerElement(v.isBusy, isSelected);
        el.addEventListener("click", (evt) => {
          evt.stopPropagation();
          selectVehicle(id);
        });
        marker = new maplibregl.Marker({ element: el })
          .setLngLat([v.telemetry.longitude, v.telemetry.latitude])
          .addTo(map);
        existing.set(id, marker);
      } else {
        marker.setLngLat([v.telemetry.longitude, v.telemetry.latitude]);
        const el = marker.getElement();
        el.classList.toggle("map-vehicle-marker--busy", v.isBusy);
        el.classList.toggle("map-vehicle-marker--selected", isSelected);
        el.style.transform = `${el.style.transform.replace(/rotate\([^)]*\)/, "")} rotate(${
          (v.telemetry.heading_rad * 180) / Math.PI
        }deg)`;
      }
    }

    for (const [id, marker] of existing) {
      if (!seen.has(id)) {
        marker.remove();
        existing.delete(id);
      }
    }
  }, [vehicles, vehicleIds, selectedVehicleId, selectVehicle]);

  return <div ref={containerRef} className="map-view" />;
}
