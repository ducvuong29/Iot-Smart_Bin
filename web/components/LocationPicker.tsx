'use client';
import { useEffect, useRef, useState } from 'react';
import { api, type GeoResponse, type GeoResult, type LocationWarning } from '@/lib/api';
import { BinMap, type ViewRequest } from '@/components/BinMap';
import { inHanoiSoftBounds } from '@/lib/geo.mts';

export type LocationValue = {
  lat: number | null; lng: number | null; address: string; location_note: string;
  location_source: 'GPS' | 'GEOCODE' | 'MANUAL_PIN' | null; location_accuracy_m: number | null;
  confirmed: boolean; // bắt buộc true trước khi lưu toạ độ (PATCH /bins/:id/management cần location_confirmed)
};

export type LocationPickerProps = {
  value: LocationValue;
  onChange: (v: LocationValue) => void;
  warnings?: LocationWarning[];          // cảnh báo 409 từ máy chủ; "Vẫn lưu" gửi lại acknowledge_warnings:true
  onAcknowledge?: () => void;
  disabled?: boolean;
};

const BAD_ACCURACY_M = 100;
const GEO_DOWN_MSG = 'Dịch vụ tìm địa chỉ không hoạt động, nhập tay và đặt ghim trên bản đồ';

export const validLat = (n: number) => Number.isFinite(n) && n >= -90 && n <= 90;
export const validLng = (n: number) => Number.isFinite(n) && n >= -180 && n <= 180;

// Chọn vị trí thùng: (1) GPS điện thoại, (2) địa chỉ + gợi ý hoặc ghim tay. Vị trí GPS/gợi ý chỉ là đề xuất, phải xác nhận mới lưu.
// Không lưu lịch sử vị trí của điện thoại: chỉ đọc một lần khi bấm nút, không watchPosition, không ghi localStorage.
export function LocationPicker({ value, onChange, warnings = [], onAcknowledge, disabled = false }: LocationPickerProps) {
  const [mode, setMode] = useState<'gps' | 'address' | null>(null);
  const [busy, setBusy] = useState<'gps' | 'search' | null>(null);
  const [msg, setMsg] = useState('');
  const [geoDown, setGeoDown] = useState(false);
  const [results, setResults] = useState<GeoResult[]>([]);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [addrChanged, setAddrChanged] = useState(false);
  // Có sẵn ghim khi mở (sửa thùng): căn bản đồ vào ghim, kể cả ghim ngoài khuôn viên Bách khoa
  const [view, setView] = useState<ViewRequest | undefined>(() => value.lat !== null && value.lng !== null
    ? { kind: 'bounds', nonce: 0, bounds: [[value.lat - 0.003, value.lng - 0.003], [value.lat + 0.003, value.lng + 0.003]] }
    : undefined);
  const [latText, setLatText] = useState(value.lat === null ? '' : String(value.lat));
  const [lngText, setLngText] = useState(value.lng === null ? '' : String(value.lng));

  const valueRef = useRef(value);
  valueRef.current = value;
  const searchId = useRef(0);   // kết quả tìm trễ/cũ bị bỏ
  const reverseId = useRef(0);
  const nonce = useRef(0);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // Giữ ô toạ độ (Nâng cao) khớp khi ghim đổi từ bản đồ/GPS
  useEffect(() => {
    setLatText((t) => (value.lat === null ? '' : Number(t) === value.lat ? t : String(value.lat)));
    setLngText((t) => (value.lng === null ? '' : Number(t) === value.lng ? t : String(value.lng)));
  }, [value.lat, value.lng]);

  const patch = (p: Partial<LocationValue>) => onChange({ ...valueRef.current, ...p });

  function flyTo(lat: number, lng: number, accuracy: number | null) {
    const d = Math.max(0.0012, ((accuracy ?? 0) / 111_000) * 1.5);
    setView({ kind: 'bounds', nonce: ++nonce.current, bounds: [[lat - d, lng - d], [lat + d, lng + d]] });
  }

  function placePin(lat: number, lng: number, source: LocationValue['location_source'], accuracy: number | null, fly: boolean) {
    patch({ lat, lng, location_source: source, location_accuracy_m: accuracy, confirmed: false });
    setAddrChanged(false);
    if (fly) flyTo(lat, lng, accuracy);
  }

  async function suggest(lat: number, lng: number) {
    const id = ++reverseId.current;
    setSuggestion(null);
    try {
      const r = await api<GeoResponse>(`/geocode/reverse?lat=${lat}&lng=${lng}`);
      if (!mounted.current || id !== reverseId.current) return; // trả lời trễ: bỏ
      if (!r.available) { setGeoDown(true); return; }
      setSuggestion(r.results[0]?.label ?? null); // chỉ là gợi ý, không tự ghi đè địa chỉ
    } catch { if (mounted.current && id === reverseId.current) setGeoDown(true); }
  }

  function useGps() {
    setMode('gps');
    setMsg('');
    if (!navigator.geolocation || !window.isSecureContext) {
      setMsg('Trình duyệt không cho lấy vị trí ở kết nối không bảo mật (HTTP). Hãy nhập địa chỉ hoặc đặt ghim trên bản đồ.');
      setMode('address');
      return;
    }
    setBusy('gps');
    setMsg('Đang lấy vị trí…');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!mounted.current) return;
        setBusy(null);
        const acc = Math.round(coords.accuracy);
        placePin(coords.latitude, coords.longitude, 'GPS', acc, true);
        if (acc > BAD_ACCURACY_M) {
          setMsg(`Độ chính xác thấp (khoảng ${acc} m). Hãy kéo ghim đến đúng vị trí thùng hoặc nhập địa chỉ.`);
          setMode('address');
        } else {
          setMsg('Đây là vị trí điện thoại, hãy đứng cạnh thùng và xác nhận.');
        }
        suggest(coords.latitude, coords.longitude);
      },
      (err) => {
        if (!mounted.current) return;
        setBusy(null);
        setMode('address');
        setMsg(err.code === err.PERMISSION_DENIED
          ? 'Bạn chưa cho phép truy cập vị trí. Hãy nhập địa chỉ hoặc đặt ghim trên bản đồ.'
          : err.code === err.TIMEOUT
            ? 'Lấy vị trí quá thời gian. Hãy thử lại, nhập địa chỉ hoặc đặt ghim trên bản đồ.'
            : 'Không xác định được vị trí. Hãy nhập địa chỉ hoặc đặt ghim trên bản đồ.');
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  }

  function onAddress(text: string) {
    searchId.current++; // kết quả tìm đang chờ không được ghi đè chữ người dùng vừa sửa
    setResults([]);
    const v = valueRef.current;
    if (v.lat !== null && text !== v.address) setAddrChanged(true);
    onChange({ ...v, address: text, confirmed: v.lat !== null && text !== v.address ? false : v.confirmed });
  }

  async function search() {
    const q = value.address.trim();
    if (q.length < 3) { setMsg('Nhập ít nhất 3 ký tự để tìm địa chỉ.'); return; }
    const id = ++searchId.current;
    setBusy('search');
    setMsg('');
    setResults([]);
    try {
      const r = await api<GeoResponse>(`/geocode/search?q=${encodeURIComponent(q)}`);
      if (!mounted.current || id !== searchId.current) return;
      setBusy(null);
      if (!r.available) { setGeoDown(true); setMsg(r.error ?? GEO_DOWN_MSG); return; }
      setGeoDown(false);
      setResults(r.results);
      if (!r.results.length) setMsg('Không tìm thấy địa chỉ phù hợp. Giữ nguyên chữ đã nhập và đặt ghim trên bản đồ.');
    } catch {
      if (!mounted.current || id !== searchId.current) return;
      setBusy(null);
      setGeoDown(true);
      setMsg(GEO_DOWN_MSG);
    }
  }

  function choose(r: GeoResult) {
    searchId.current++;
    setResults([]);
    onChange({ ...valueRef.current, address: r.label, lat: r.lat, lng: r.lng, location_source: 'GEOCODE', location_accuracy_m: null, confirmed: false });
    setAddrChanged(false);
    flyTo(r.lat, r.lng, null);
    setMsg('Đã đặt ghim theo địa chỉ. Kiểm tra ghim rồi xác nhận.');
  }

  function useSuggestion() {
    if (!suggestion) return;
    patch({ address: suggestion });
    setSuggestion(null);
  }

  function onCoord(which: 'lat' | 'lng', text: string) {
    (which === 'lat' ? setLatText : setLngText)(text);
    const la = which === 'lat' ? text : latText;
    const ln = which === 'lng' ? text : lngText;
    if (la.trim() === '' || ln.trim() === '') return;
    const a = Number(la), b = Number(ln);
    if (validLat(a) && validLng(b)) placePin(a, b, 'MANUAL_PIN', null, true);
  }

  const latBad = latText.trim() !== '' && !validLat(Number(latText));
  const lngBad = lngText.trim() !== '' && !validLng(Number(lngText));
  const hasPin = value.lat !== null && value.lng !== null;
  const far = hasPin && !inHanoiSoftBounds(value.lat!, value.lng!);
  const pin = hasPin ? { lat: value.lat!, lng: value.lng!, accuracy_m: value.location_accuracy_m } : null;

  return (
    <fieldset className="location-picker" disabled={disabled} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <div className="row">
        <button type="button" onClick={useGps} disabled={busy === 'gps'}>Dùng vị trí hiện tại</button>
        <button type="button" onClick={() => { setMode('address'); setMsg(''); }}>Nhập địa chỉ hoặc chọn trên bản đồ</button>
        {hasPin && <button type="button" onClick={() => { patch({ lat: null, lng: null, location_source: null, location_accuracy_m: null, confirmed: false }); setSuggestion(null); }}>Bỏ ghim</button>}
      </div>
      {mode === 'gps' && !msg && <p className="muted">Trình duyệt sẽ hỏi quyền truy cập vị trí. Vị trí chỉ dùng một lần cho thùng này, không lưu lịch sử.</p>}
      {msg && <p className="muted" role="status">{msg}</p>}
      {geoDown && <div className="card error" role="alert">{GEO_DOWN_MSG}</div>}

      <div className="form" style={{ marginTop: 8 }}>
        <label style={{ gridColumn: '1 / -1' }}>Địa chỉ
          <span className="row">
            <input style={{ flex: 1, minWidth: 200, width: 'auto' }} value={value.address} maxLength={300} placeholder="Số nhà, đường, phường, Hà Nội"
              onChange={(e) => onAddress(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } }} />
            <button type="button" onClick={search} disabled={busy === 'search'}>{busy === 'search' ? 'Đang tìm…' : 'Tìm'}</button>
          </span>
        </label>
        <label style={{ gridColumn: '1 / -1' }}>Mô tả vị trí (ví dụ: cạnh cổng sau, tầng 1)
          <input value={value.location_note} maxLength={500} onChange={(e) => patch({ location_note: e.target.value })} />
        </label>
      </div>

      {suggestion && suggestion !== value.address && (
        <p className="muted">Địa chỉ gợi ý theo vị trí: <b>{suggestion}</b> <button type="button" onClick={useSuggestion}>Dùng địa chỉ này</button></p>
      )}
      {results.length > 0 && (
        <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0' }}>
          {results.map((r, i) => (
            <li key={`${r.lat},${r.lng},${i}`} style={{ marginBottom: 4 }}>
              <button type="button" style={{ textAlign: 'left', width: '100%' }} onClick={() => choose(r)}>
                <b>{r.short}</b><br /><span className="muted">{r.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div style={{ marginTop: 8 }}>
        <BinMap bins={[]} height={300} pin={pin} onPinChange={(p) => placePin(p.lat, p.lng, 'MANUAL_PIN', null, false)} pickMode viewRequest={view} />
      </div>
      <p className="muted">
        {hasPin ? 'Kéo ghim hoặc bấm vào bản đồ để chỉnh vị trí.' : 'Chưa có ghim. Bấm vào bản đồ để đặt ghim.'}
        {value.location_source && hasPin && ` Nguồn: ${{ GPS: 'GPS điện thoại', GEOCODE: 'Tìm theo địa chỉ', MANUAL_PIN: 'Ghim tay' }[value.location_source]}.`}
        {value.location_accuracy_m !== null && ` Sai số khoảng ${value.location_accuracy_m} m.`}
      </p>

      {addrChanged && hasPin && <p className="error" role="alert">Địa chỉ đã thay đổi sau khi đặt ghim. Hãy kiểm tra lại ghim rồi xác nhận lại.</p>}
      {far && <p className="error" role="alert">Vị trí nằm ngoài khu vực Hà Nội. Nếu thùng thật sự ở đây, hãy xác nhận lại bên dưới.</p>}
      {warnings.map((w) => <p key={w.code} className="error" role="alert">{w.message}</p>)}
      {warnings.length > 0 && onAcknowledge && <button type="button" onClick={onAcknowledge}>Vẫn lưu</button>}

      <details style={{ marginTop: 8 }}>
        <summary>Nâng cao</summary>
        <div className="form" style={{ marginTop: 8 }}>
          <label>Vĩ độ (-90 đến 90)<input inputMode="decimal" value={latText} onChange={(e) => onCoord('lat', e.target.value)} aria-invalid={latBad} /></label>
          <label>Kinh độ (-180 đến 180)<input inputMode="decimal" value={lngText} onChange={(e) => onCoord('lng', e.target.value)} aria-invalid={lngBad} /></label>
        </div>
        {(latBad || lngBad) && <p className="error" role="alert">Toạ độ không hợp lệ: vĩ độ từ -90 đến 90, kinh độ từ -180 đến 180.</p>}
      </details>

      <label className="check" style={{ marginTop: 10 }}>
        <input type="checkbox" checked={value.confirmed} disabled={!hasPin || latBad || lngBad}
          onChange={(e) => { patch({ confirmed: e.target.checked }); if (e.target.checked) setAddrChanged(false); }} />
        <span>{far ? 'Tôi xác nhận vị trí này nằm ngoài Hà Nội và đúng với thùng' : 'Tôi xác nhận ghim đúng vị trí thùng'}</span>
      </label>
    </fieldset>
  );
}
