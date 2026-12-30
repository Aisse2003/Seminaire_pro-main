import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface Pin { id: string; name: string; latitude: number; longitude: number }

export default function MapView({ center, pins, radiusKm, onPick }: {
  center: [number, number];
  pins: Pin[];
  radiusKm?: number;
  onPick?: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    map.current = L.map(box.current!, { scrollWheelZoom: false }).setView([14.6, -17.1], 10);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => { map.current?.remove(); };
  }, []);

  useEffect(() => {
    layer.current!.clearLayers();
    if (radiusKm) {
      const circle = L.circle(center, { radius: radiusKm * 1000, color: "#0b4f5c", weight: 1.5, fillOpacity: 0.06 }).addTo(layer.current!);
      map.current!.fitBounds(circle.getBounds());
    } else map.current!.setView(center, 14);
    for (const p of pins) {
      const label = document.createElement("span");
      label.textContent = p.name;
      const marker = L.marker([p.latitude, p.longitude], {
        title: p.name,
        alt: p.name,
        icon: L.divIcon({ className: "pin", html: label.outerHTML, iconSize: [0, 0] }),
      }).addTo(layer.current!);
      if (onPick) marker.on("click", () => onPick(p.id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center[0], center[1], radiusKm, pins]);

  return <div ref={box} className="map" />;
}
