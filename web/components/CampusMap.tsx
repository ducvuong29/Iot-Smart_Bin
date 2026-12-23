'use client';
// Bản đồ khuôn viên HUST bị khóa trong khuôn viên (giữ nguyên bản cũ cho /tasks: sinh viên chỉ làm việc trong HUST).
import { useEffect, useRef, useState } from 'react';
import type { Map as LeafletMap, LayerGroup, Polygon } from 'leaflet';
import { type Bin, binHref, fmtPct, type Place, type RoutePlan, STATE_LABEL } from '@/lib/api';
import { campusBoundary, campusPlaces, isOnCampus } from '@/lib/campus';

const COLOR = { FULL: '#d64545', WARN: '#e0a100', NORMAL: '#2f9e44', UNKNOWN: '#868e96', OFFLINE: '#495057' };
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const campusExtent = campusBoundary.flat();

// Bản đồ OpenStreetMap (cần Internet để tải nền bản đồ; không có mạng thì các điểm vẫn hiện trên nền trống)
// fitKey: đổi giá trị (vd. khu vực đang lọc) thì bản đồ tự căn lại theo các thùng đang hiện
// route: tô tuyến lên đường và đánh số thùng theo thứ tự đi; onPick: có thì bấm bản đồ sẽ trả về tọa độ
export function CampusMap({ bins, height = 360, fitKey = '', route = null, start = null, end = null, places, focus, onPick }: {
  bins: Bin[]; height?: number | string; fitKey?: string; route?: RoutePlan | null; start?: Place | null; end?: Place | null;
  places?: Place[]; focus?: Place[];
  onPick?: (p: { lat: number; lng: number }) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const routeLayer = useRef<LayerGroup | null>(null);
  const placeLayer = useRef<LayerGroup | null>(null);
  const buildings = useRef<Polygon[]>([]);
  const resize = useRef<ResizeObserver | null>(null);
  const [ready, setReady] = useState(false);
  const [place, setPlace] = useState('');
  const pick = useRef(onPick);
  pick.current = onPick;
  const fitted = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    import('leaflet').then((L) => {
      if (cancelled || !box.current || map.current) return;
      const bounds = L.latLngBounds(campusExtent);
      const campusMap = L.map(box.current, { maxZoom: 20, maxBounds: bounds, maxBoundsViscosity: 1 });
      map.current = campusMap;
      const padding = L.point(36, 36);
      const limitZoom = () => {
        campusMap.setMinZoom(0);
        campusMap.setMinZoom(Math.min(18, campusMap.getBoundsZoom(bounds, false, padding)));
      };
      limitZoom();
      campusMap.on('resize', limitZoom);
      campusMap.fitBounds(bounds, { padding: [18, 18], maxZoom: 18 });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxNativeZoom: 19, maxZoom: 20, noWrap: true, bounds,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      }).addTo(campusMap);
      const mask = campusMap.createPane('campusMask');
      mask.style.zIndex = '645';
      mask.style.pointerEvents = 'none';
      const outside = bounds.pad(10);
      L.polygon([
        [outside.getNorthWest(), outside.getNorthEast(), outside.getSouthEast(), outside.getSouthWest()],
        ...campusBoundary.map((ring) => ring.map(([lat, lng]) => L.latLng(lat, lng))),
      ], {
        pane: 'campusMask', interactive: false, stroke: false,
        fillColor: '#e9ecef', fillOpacity: 1, fillRule: 'evenodd',
      }).addTo(campusMap);
      L.polygon(campusBoundary.map((ring) => [ring]), {
        color: '#974330', weight: 2, dashArray: '6 5', fillOpacity: 0, interactive: false,
      }).addTo(campusMap);
      buildings.current = campusPlaces.map(({ name, outline }) =>
        L.polygon(outline, { color: '#9b5241', weight: 1, fillColor: '#c67a63', fillOpacity: 0.28, interactive: false })
          .addTo(campusMap)
          .bindTooltip(escape(name), { permanent: true, direction: 'center', className: 'campus-label' }),
      );
      const updateLabels = () => box.current?.classList.toggle('show-campus-labels', campusMap.getZoom() >= 18);
      campusMap.on('zoomend', updateLabels);
      updateLabels();
      routeLayer.current = L.layerGroup().addTo(map.current); // dưới các điểm thùng
      layer.current = L.layerGroup().addTo(map.current);
      placeLayer.current = L.layerGroup().addTo(map.current);
      map.current.on('click', ({ latlng: { lat, lng } }) => {
        if (isOnCampus(lat, lng)) pick.current?.({ lat, lng });
      });
      // Khung bản đồ đổi bề rộng sau khi bố cục ổn định (cột nhiệm vụ tải xong): vẽ lại lưới ô bản đồ cho đủ khung
      resize.current = new ResizeObserver(() => campusMap.invalidateSize());
      resize.current.observe(box.current);
      setReady(true);
    });
    return () => {
      cancelled = true;
      resize.current?.disconnect();
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (ready) import('leaflet').then((L) => { if (!cancelled) draw(L); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, bins, route, fitKey]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    import('leaflet').then((L) => {
      if (cancelled || !map.current || !routeLayer.current) return;
      routeLayer.current.clearLayers();
      if (route) {
        L.polyline(route.path, { color: '#fff', weight: 10, opacity: 0.9, interactive: false }).addTo(routeLayer.current);
        const line = L.polyline(route.path, { color: '#1c64c4', weight: 6, interactive: false }).addTo(routeLayer.current);
        map.current.fitBounds(line.getBounds(), { padding: [30, 30] });
      }
      const same = start && end && start.lat === end.lat && start.lng === end.lng;
      for (const [p, text] of [[start, same ? 'Đầu & cuối' : 'Đầu'], [same ? null : end, 'Cuối']] as const) {
        if (p) L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'pin', html: `<span>${text}</span>`, iconSize: [0, 0] }), interactive: false, zIndexOffset: 1000 }).addTo(routeLayer.current);
      }
    });
    return () => { cancelled = true; };
  }, [ready, route, start, end]);

  useEffect(() => {
    if (!ready || !places) return;
    let cancelled = false;
    import('leaflet').then((L) => {
      if (cancelled || !placeLayer.current) return;
      const markers = placeLayer.current;
      markers.clearLayers();
      for (const p of places) {
        if (!isOnCampus(p.lat, p.lng)) continue;
        L.circleMarker([p.lat, p.lng], {
          radius: 8, color: '#fff', weight: 2, fillColor: p.binId ? '#a03d27' : '#17674d', fillOpacity: 1,
        }).bindTooltip(escape(p.label), { direction: 'top', offset: [0, -6] }).addTo(markers);
      }
    });
    return () => { cancelled = true; };
  }, [ready, places]);

  useEffect(() => {
    if (ready && focus?.length) {
      map.current?.fitBounds(focus.map(({ lat, lng }) => [lat, lng]), { padding: [45, 45], maxZoom: 19 });
    }
  }, [ready, focus]);

  useEffect(() => { map.current?.invalidateSize(); }, [height]);

  function draw(L: typeof import('leaflet')) {
    if (!map.current || !layer.current) return;
    layer.current.clearLayers();
    const points: [number, number][] = [];
    for (const b of bins) {
      if (b.lat === null || b.lng === null || !isOnCampus(b.lat, b.lng)) continue;
      points.push([b.lat, b.lng]);
      const stop = route ? route.order.indexOf(b.id) + 1 : 0;
      const marker = stop
        ? L.marker([b.lat, b.lng], { icon: L.divIcon({ className: 'stop-no', html: `<span style="background:${COLOR[b.state]}">${stop}</span>`, iconSize: [24, 24] }) })
        : L.circleMarker([b.lat, b.lng], { radius: 11, color: '#fff', weight: 2, fillColor: COLOR[b.state], fillOpacity: 0.95 });
      marker
        .bindPopup(`<b>${escape(b.name)}</b> (${escape(b.code)})<br>${STATE_LABEL[b.state]} · ${fmtPct(b.fill_pct)}<br><a href="${escape(binHref(b))}">Xem chi tiết</a>`)
        // có tuyến thì chỉ hiện khi rê chuột, để không che đường
        .bindTooltip(route ? `${escape(b.name)} · ${fmtPct(b.fill_pct)}` : fmtPct(b.fill_pct), { permanent: !route, direction: 'top', offset: [0, -10] })
        .addTo(layer.current);
    }
    if (fitted.current !== fitKey) {
      if (fitKey && points.length && !route) map.current.fitBounds(points, { padding: [40, 40], maxZoom: 18 });
      else if (!fitKey && fitted.current !== null && !route) {
        map.current.fitBounds(campusExtent, { padding: [18, 18], maxZoom: 18 });
      }
      fitted.current = fitKey;
    }
  }

  function locate(value: string) {
    setPlace(value);
    const building = value ? buildings.current[Number(value)] : null;
    map.current?.fitBounds(building?.getBounds() ?? campusExtent, {
      padding: building ? [44, 44] : [18, 18], maxZoom: building ? 20 : 18,
    });
  }

  // Lớp bọc riêng: đổi className của chính khung bản đồ sẽ xoá mất class của Leaflet
  return (
    <div className={onPick ? 'picking' : undefined}>
      <div className="campus-controls">
        <select aria-label="Tìm tòa nhà hoặc địa điểm" value={place} onChange={(event) => locate(event.target.value)} disabled={!ready}>
          <option value="">Tìm tòa nhà hoặc địa điểm</option>
          {campusPlaces.map(({ name }, index) => <option key={name} value={index}>{name}</option>)}
        </select>
        <button type="button" onClick={() => locate('')} disabled={!ready}>Toàn khuôn viên</button>
      </div>
      <div ref={box} className="map" style={{ height }} />
    </div>
  );
}
