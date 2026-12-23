'use client';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { Map as LeafletMap, LayerGroup } from 'leaflet';
import {
  type Bin, binHref, type Depot, fmtFill, type Heatmap, type Place, type RoutePlan, SOURCE_LABEL, STATE_ICON, STATE_LABEL, type State,
} from '@/lib/api';
import { campusBoundary } from '@/lib/campus';
import { CLUSTER_OFF_ZOOM, clusterPoints } from '@/lib/cluster.mts';
import { type Bounds, HANOI_VIEW, HUST_VIEW } from '@/lib/geo.mts';

export type MapPin = { lat: number; lng: number; accuracy_m?: number | null };
// Yêu cầu đổi khung nhìn từ bên ngoài: đổi nonce để gửi lại cùng một loại. Chỉ đổi khung nhìn, không đụng bộ lọc/chọn/tổng số.
export type ViewRequest = { kind: 'hust' | 'hanoi' | 'me' | 'bounds'; nonce: number; bounds?: Bounds };

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const FILL: Record<State, string> = { FULL: '#d64545', WARN: '#e0a100', NORMAL: '#2f9e44', UNKNOWN: '#ffffff', OFFLINE: '#495057' };
const STROKE: Record<State, string> = { FULL: '#7f1d1d', WARN: '#6b4e00', NORMAL: '#14532d', UNKNOWN: '#6b7280', OFFLINE: '#111827' };

// Hình dạng theo trạng thái (không chỉ dựa vào màu): tam giác Đầy, thoi Sắp đầy, tròn Bình thường, vòng rỗng Chưa có dữ liệu, chữ X Mất kết nối
function shape(state: State, extra: string) {
  const f = `fill="${FILL[state]}" stroke="${STROKE[state]}" ${extra}`;
  switch (state) {
    case 'FULL': return `<polygon points="15,3 28,27 2,27" ${f}/>`;
    case 'WARN': return `<polygon points="15,2 28,15 15,28 2,15" ${f}/>`;
    case 'OFFLINE': return `<circle cx="15" cy="15" r="12" ${f}/><path d="M10 10l10 10M20 10L10 20" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>`;
    case 'UNKNOWN': return `<circle cx="15" cy="15" r="11" ${f}/><text x="15" y="20" text-anchor="middle" font-size="14" font-weight="700" fill="#6b7280">?</text>`;
    default: return `<circle cx="15" cy="15" r="12" ${f}/>`;
  }
}

function binIcon(L: typeof import('leaflet'), b: Bin, selected: boolean, stop: number) {
  const dash = b.source === 'SIMULATED' ? 'stroke-dasharray="3 2"' : '';
  const label = stop ? String(stop) : escapeHtml(fmtFill(b) === 'Chờ số đo mới' ? '…' : fmtFill(b));
  return L.divIcon({
    className: `bin-marker${selected ? ' selected' : ''}`,
    html: `<svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">${shape(b.state, `stroke-width="${selected ? 4 : 2}" ${dash}`)}</svg><span class="bin-pct">${label}</span>`,
    iconSize: [30, 44], iconAnchor: [15, 15],
  });
}

function clusterIcon(L: typeof import('leaflet'), state: State, count: number) {
  return L.divIcon({
    className: 'bin-marker cluster',
    html: `<svg width="40" height="40" viewBox="-5 -5 40 40" aria-hidden="true">${shape(state, 'stroke-width="2"')}</svg><span class="cluster-n">${count}</span>`,
    iconSize: [40, 40], iconAnchor: [20, 20],
  });
}

function popupEl(b: Bin, selectable: boolean, selected: boolean, onToggle: (id: number) => void) {
  const el = document.createElement('div');
  el.className = 'bin-popup';
  const add = (tag: string, text: string, cls?: string) => {
    const n = document.createElement(tag);
    n.textContent = text;
    if (cls) n.className = cls;
    el.appendChild(n);
    return n;
  };
  add('b', `${b.name} (${b.code})`);
  add('div', `${STATE_ICON[b.state]} ${STATE_LABEL[b.state]} · ${fmtFill(b)}`);
  if (b.source === 'SIMULATED') add('div', SOURCE_LABEL.SIMULATED, 'popup-sim');
  if (b.address || b.area_name) add('div', [b.address, b.area_name].filter(Boolean).join(' · '), 'muted');
  const link = document.createElement('a');
  link.href = binHref(b);
  link.textContent = 'Xem chi tiết';
  el.appendChild(link);
  if (selectable) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = selected ? 'Bỏ chọn' : 'Chọn thùng này';
    btn.onclick = () => onToggle(b.id);
    el.appendChild(btn);
  }
  return el;
}

// Bản đồ OpenStreetMap cho cả Hà Nội, mở ở khuôn viên Bách khoa. Không giới hạn vùng xem.
// Ba nút "Bách khoa", "Toàn Hà Nội", "Vị trí của tôi" (và viewRequest) chỉ đổi khung nhìn.
// Thùng không có toạ độ không vẽ (danh sách "Thiếu vị trí" xử lý ở BinExplorer).
// fitKey chỉ còn để các trang cũ chưa viết lại vẫn biên dịch; không dùng.
export function BinMap({
  bins, height = 360, selectedIds, onToggleSelect, highlightId = null, route = null, start = null, end = null,
  pin = null, onPinChange, pickMode = false, onPick, heat = null, viewRequest, onMarkerClick, depots = null, controls,
}: {
  bins: Bin[]; height?: number | string; fitKey?: string;
  selectedIds?: number[]; onToggleSelect?: (id: number) => void; highlightId?: number | null;
  route?: RoutePlan | null; start?: Place | null; end?: Place | null;
  pin?: MapPin | null; onPinChange?: (p: MapPin) => void; pickMode?: boolean;
  onPick?: (p: { lat: number; lng: number }) => void;
  heat?: { points: Heatmap['points']; unit: string } | null;
  viewRequest?: ViewRequest;
  depots?: Depot[] | null; // điểm tập kết (đã lọc đang dùng); null = không vẽ
  onMarkerClick?: (id: number) => void; // bấm vào ghim thùng (không gọi cho cụm)
  controls?: ReactNode; // điều khiển thêm của trang, đặt cuối hàng nút bản đồ
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layers = useRef<{ bins: LayerGroup; route: LayerGroup; heat: LayerGroup; pin: LayerGroup; me: LayerGroup; depots: LayerGroup } | null>(null);
  const markers = useRef(new Map<number, import('leaflet').Marker>());
  const openId = useRef<number | null>(null);
  const redrawing = useRef(false);
  const pending = useRef<number | null>(null);
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState<number>(HUST_VIEW.zoom);
  const [geoMsg, setGeoMsg] = useState('');
  const markerClick = useRef(onMarkerClick);
  markerClick.current = onMarkerClick;
  const toggle = useRef(onToggleSelect);
  toggle.current = onToggleSelect;
  const pinChange = useRef(onPinChange);
  pinChange.current = onPinChange;
  const picker = useRef({ pickMode, onPick });
  picker.current = { pickMode, onPick };

  useEffect(() => {
    let cancelled = false;
    import('leaflet').then((L) => {
      if (cancelled || !box.current || map.current) return;
      const m = L.map(box.current, { maxZoom: 19 });
      map.current = m;
      m.fitBounds(HUST_VIEW.bounds, { padding: [18, 18], maxZoom: HUST_VIEW.zoom });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      }).addTo(m);
      // Đường viền khuôn viên chỉ để tham chiếu, không che hay giới hạn bản đồ
      L.polygon(campusBoundary.map((ring) => [ring]), { color: '#17674d', weight: 2, dashArray: '6 5', fillOpacity: 0, interactive: false }).addTo(m);
      layers.current = {
        heat: L.layerGroup().addTo(m), route: L.layerGroup().addTo(m), bins: L.layerGroup().addTo(m),
        pin: L.layerGroup().addTo(m), me: L.layerGroup().addTo(m), depots: L.layerGroup().addTo(m),
      };
      m.on('zoomend', () => setZoom(m.getZoom()));
      m.on('popupopen', (e) => {
        for (const [id, mk] of markers.current) if (mk.getPopup() === e.popup) openId.current = id;
      });
      m.on('popupclose', () => { if (!redrawing.current) openId.current = null; });
      m.on('click', ({ latlng: { lat, lng } }) => {
        const { pickMode: pm, onPick: op } = picker.current;
        if (op) op({ lat, lng });
        else if (pm) pinChange.current?.({ lat, lng });
      });
      setReady(true);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      layers.current = null;
      markers.current.clear();
    };
  }, []);

  // Đổi kích thước khung (cột danh sách, ngăn kéo trên điện thoại) thì Leaflet cần tính lại
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => map.current?.invalidateSize());
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { map.current?.invalidateSize(); }, [height]);

  const openPending = () => {
    const id = pending.current;
    const mk = id === null ? undefined : markers.current.get(id);
    if (mk) { mk.openPopup(); pending.current = null; }
  };

  // Thùng + cụm
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    import('leaflet').then((L) => {
      if (cancelled || !layers.current || !map.current) return;
      const m = map.current;
      const keep = openId.current;
      redrawing.current = true;
      layers.current.bins.clearLayers();
      markers.current.clear();
      const selected = new Set(selectedIds ?? []);
      const located = bins.filter((b) => b.lat !== null && b.lng !== null);
      const addBin = (b: Bin) => {
        const stop = route ? route.order.indexOf(b.id) + 1 : 0;
        const mk = L.marker([b.lat!, b.lng!], { icon: binIcon(L, b, selected.has(b.id), stop), keyboard: true, title: `${b.name} · ${STATE_LABEL[b.state]}`, riseOnHover: true })
          .bindPopup(() => popupEl(b, !!toggle.current, selected.has(b.id), (id) => toggle.current?.(id)), { maxWidth: 240, autoPanPadding: [16, 16] })
          .addTo(layers.current!.bins);
        mk.on('click', () => markerClick.current?.(b.id));
        markers.current.set(b.id, mk);
      };
      if (route) located.forEach(addBin); // có tuyến thì mọi điểm dừng đều đánh số, không gom
      else {
        const byId = new Map(located.map((b) => [b.id, b]));
        for (const c of clusterPoints(located.map((b) => ({ id: b.id, lat: b.lat!, lng: b.lng!, state: b.state })), m.getZoom())) {
          if (c.count === 1) { addBin(byId.get(c.items[0].id)!); continue; }
          const members = c.items.map((p) => byId.get(p.id)!);
          const mk = L.marker([c.lat, c.lng], { icon: clusterIcon(L, c.state, c.count), title: `${c.count} thùng · tệ nhất: ${STATE_LABEL[c.state]}` }).addTo(layers.current!.bins);
          if (m.getZoom() >= CLUSTER_OFF_ZOOM) {
            // Không tách thêm được: liệt kê các thùng trùng vị trí
            const el = document.createElement('div');
            el.className = 'bin-popup';
            members.forEach((b) => {
              const a = document.createElement('a');
              a.href = binHref(b);
              a.textContent = `${STATE_ICON[b.state]} ${b.name} (${b.code}) · ${fmtFill(b)}`;
              a.style.display = 'block';
              el.appendChild(a);
            });
            mk.bindPopup(el);
          } else {
            mk.on('click', () => m.fitBounds(L.latLngBounds(members.map((b) => [b.lat!, b.lng!])), { padding: [60, 60], maxZoom: 19 }));
          }
        }
      }
      redrawing.current = false;
      if (keep !== null) pending.current = keep;
      openPending();
    });
    return () => { cancelled = true; };
  }, [ready, bins, selectedIds, route, zoom]);

  // Chọn từ danh sách/cảnh báo: bay tới thùng và mở thông tin (kể cả thùng ngoài khung nhìn hiện tại)
  useEffect(() => {
    if (!ready || highlightId === null || !map.current) return;
    const b = bins.find((x) => x.id === highlightId);
    if (!b || b.lat === null || b.lng === null) return;
    pending.current = b.id;
    const m = map.current;
    const target = Math.max(m.getZoom(), CLUSTER_OFF_ZOOM);
    m.once('moveend', openPending);
    m.flyTo([b.lat, b.lng], target, { duration: 0.6 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, highlightId]);

  // Tuyến + điểm đầu/cuối
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    import('leaflet').then((L) => {
      if (cancelled || !map.current || !layers.current) return;
      const g = layers.current.route;
      g.clearLayers();
      if (route) {
        L.polyline(route.path, { color: '#fff', weight: 10, opacity: 0.9, interactive: false }).addTo(g);
        const line = L.polyline(route.path, { color: '#1c64c4', weight: 6, interactive: false }).addTo(g);
        map.current.fitBounds(line.getBounds(), { padding: [30, 30] });
      }
      const same = start && end && start.lat === end.lat && start.lng === end.lng;
      for (const [p, text] of [[start, same ? 'Đầu & cuối' : 'Đầu'], [same ? null : end, 'Cuối']] as const) {
        if (p) L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'pin pin-end', html: `<i></i><span>${text}</span>`, iconSize: [0, 0] }), interactive: false, zIndexOffset: -500 }).addTo(g); // nằm dưới ghim thùng, nhãn lệch sang trái
      }
    });
    return () => { cancelled = true; };
  }, [ready, route, start, end]);

  // Bản đồ nhiệt: vòng tròn bán kính mét, độ đậm theo số lượt
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    import('leaflet').then((L) => {
      if (cancelled || !layers.current) return;
      const g = layers.current.heat;
      g.clearLayers();
      if (!heat) return;
      const max = Math.max(1, ...heat.points.map((p) => p.count));
      for (const p of heat.points) {
        const r = p.count / max;
        L.circle([p.lat, p.lng], {
          radius: 40 + 160 * Math.sqrt(r), stroke: false, fillColor: r > 0.66 ? '#b91c1c' : r > 0.33 ? '#ea580c' : '#f59e0b', fillOpacity: 0.25 + 0.45 * r,
        }).bindTooltip(`${p.count} ${heat.unit}`).addTo(g);
      }
    });
    return () => { cancelled = true; };
  }, [ready, heat]);

  // Điểm tập kết: nhãn chữ (textContent, không chèn HTML), nằm dưới ghim thùng
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    import('leaflet').then((L) => {
      if (cancelled || !layers.current) return;
      const g = layers.current.depots;
      g.clearLayers();
      for (const d of depots ?? []) {
        const el = document.createElement('span');
        el.textContent = `Tập kết: ${d.name}`;
        L.marker([d.lat, d.lng], { icon: L.divIcon({ className: 'pin', html: el, iconSize: [0, 0] }), title: d.name, interactive: false, zIndexOffset: 500 }).addTo(g);
      }
    });
    return () => { cancelled = true; };
  }, [ready, depots]);

  // Ghim vị trí (kéo thả được; bấm bản đồ để đặt khi pickMode)
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    import('leaflet').then((L) => {
      if (cancelled || !layers.current) return;
      const g = layers.current.pin;
      g.clearLayers();
      if (!pin) return;
      if (pin.accuracy_m) L.circle([pin.lat, pin.lng], { radius: pin.accuracy_m, color: '#1c64c4', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(g);
      const mk = L.marker([pin.lat, pin.lng], {
        draggable: !!pinChange.current, title: 'Ghim vị trí',
        icon: L.divIcon({ className: 'pin-drop', html: '<span>Vị trí</span>', iconSize: [0, 0] }), zIndexOffset: 900,
      }).addTo(g);
      mk.on('dragend', () => { const { lat, lng } = mk.getLatLng(); pinChange.current?.({ lat, lng }); });
    });
    return () => { cancelled = true; };
  }, [ready, pin?.lat, pin?.lng, pin?.accuracy_m, onPinChange !== undefined]);

  function goHust(animate = true) { map.current?.fitBounds(HUST_VIEW.bounds, { padding: [18, 18], maxZoom: 18, animate }); }
  // Nội thành, nới ra nếu có thùng/điểm nhiệt/điểm tập kết nằm ngoài (không mở cả vùng ngoại thành khi không cần)
  function goHanoi(animate = true) {
    const [[s0, w0], [n0, e0]] = HANOI_VIEW.bounds;
    let [s1, w1, n1, e1] = [s0, w0, n0, e0];
    const pts: [number, number][] = [
      ...bins.filter((b) => b.lat !== null && b.lng !== null).map((b) => [b.lat!, b.lng!] as [number, number]),
      ...(heat?.points ?? []).map((p) => [p.lat, p.lng] as [number, number]),
      ...(depots ?? []).map((d) => [d.lat, d.lng] as [number, number]),
    ];
    for (const [la, ln] of pts) { s1 = Math.min(s1, la); n1 = Math.max(n1, la); w1 = Math.min(w1, ln); e1 = Math.max(e1, ln); }
    map.current?.fitBounds([[s1, w1], [n1, e1]], { padding: [16, 16], animate });
  }
  function goMe() {
    if (!navigator.geolocation || !window.isSecureContext) {
      setGeoMsg('Trình duyệt không cho lấy vị trí ở kết nối không bảo mật (HTTP). Hãy dùng HTTPS hoặc xem bản đồ thủ công.');
      return;
    }
    setGeoMsg('Đang lấy vị trí…');
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        const L = await import('leaflet');
        if (!map.current || !layers.current) return;
        const g = layers.current.me;
        g.clearLayers();
        const c = L.circle([coords.latitude, coords.longitude], { radius: coords.accuracy, color: '#1c64c4', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(g);
        L.marker([coords.latitude, coords.longitude], { icon: L.divIcon({ className: 'pin', html: '<span>Bạn ở đây</span>', iconSize: [0, 0] }), interactive: false, zIndexOffset: 1000 }).addTo(g);
        map.current.fitBounds(c.getBounds(), { padding: [30, 30], maxZoom: 17 });
        setGeoMsg(`Vị trí của bạn (sai số khoảng ${Math.round(coords.accuracy)} m).`);
      },
      (err) => setGeoMsg(err.code === err.PERMISSION_DENIED
        ? 'Bạn chưa cho phép truy cập vị trí. Hãy cấp quyền trong trình duyệt hoặc xem bản đồ thủ công.'
        : err.code === err.TIMEOUT ? 'Lấy vị trí quá lâu, hãy thử lại.' : 'Không xác định được vị trí.'),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  }

  const lastNonce = useRef<number | null>(null);
  useEffect(() => {
    if (!ready || !viewRequest || lastNonce.current === viewRequest.nonce) return;
    lastNonce.current = viewRequest.nonce;
    // Không dùng hiệu ứng: Leaflet bỏ qua lệnh đổi khung nhìn mới khi hiệu ứng zoom trước còn đang chạy
    if (viewRequest.kind === 'hust') goHust(false);
    else if (viewRequest.kind === 'hanoi') goHanoi(false);
    else if (viewRequest.kind === 'me') goMe();
    else if (viewRequest.bounds) map.current?.fitBounds(viewRequest.bounds, { padding: [40, 40], maxZoom: 16, animate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, viewRequest]);

  // Lớp bọc riêng: đổi className của chính khung bản đồ sẽ xoá mất class của Leaflet
  return (
    <div className={onPick || pickMode ? 'picking' : undefined}>
      <div className="map-controls">
        <button type="button" onClick={() => goHust()} disabled={!ready}>Bách khoa</button>
        <button type="button" onClick={() => goHanoi()} disabled={!ready}>Toàn Hà Nội</button>
        <button type="button" onClick={goMe} disabled={!ready}>Vị trí của tôi</button>
        {geoMsg && <span className="muted" role="status">{geoMsg}</span>}
        {controls && <div className="map-controls-extra">{controls}</div>}
      </div>
      <div ref={box} className="map" style={{ height }} />
      <ul className="map-legend" aria-label="Chú giải">
        <li><span aria-hidden="true">▲</span> Đầy</li>
        <li><span aria-hidden="true">◆</span> Sắp đầy</li>
        <li><span aria-hidden="true">●</span> Bình thường</li>
        <li><span aria-hidden="true">?</span> Chưa có dữ liệu</li>
        <li><span aria-hidden="true">✕</span> Mất kết nối</li>
        <li>Nét đứt: Mô phỏng</li>
      </ul>
    </div>
  );
}
