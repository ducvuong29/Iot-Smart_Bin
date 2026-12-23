// Proxy tìm địa chỉ tương thích Nominatim. Luôn trả GeoResponse (không ném lỗi): available=false thì UI nhập tay + ghim tay.
import type { GeoResponse, GeoResult } from '../../../web/lib/api-types.mts';
import { createCache, createLimiter } from './rate-limiter.ts';

export type GeocodeEnv = { GEOCODER_URL?: string; GEOCODER_USER_AGENT?: string };
type FetchFn = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const DISABLED = 'Dịch vụ tìm địa chỉ chưa được bật';
const FAILED = 'Dịch vụ tìm địa chỉ đang không phản hồi';
const TIMEOUT_MS = 6000;
const DEFAULT_UA = 'smart-bin-ha-noi/1.0';
const fail = (error: string): GeoResponse => ({ available: false, results: [], error });

type Raw = { display_name?: unknown; lat?: unknown; lon?: unknown; type?: unknown; category?: unknown; address?: Record<string, unknown>; name?: unknown };

// 2-3 thành phần đầu của địa chỉ để phân biệt các kết quả cùng tên
function shortLabel(r: Raw, label: string): string {
  const a = r.address ?? {};
  const str = (k: string) => (typeof a[k] === 'string' ? (a[k] as string) : '');
  const road = [str('house_number'), str('road')].filter(Boolean).join(' ');
  const parts = [typeof r.name === 'string' ? r.name : '', road, str('suburb') || str('quarter') || str('neighbourhood'), str('city_district') || str('district')]
    .filter((p, i, all) => p && all.indexOf(p) === i);
  const picked = parts.slice(0, 3);
  return (picked.length ? picked : label.split(',').map((p) => p.trim()).filter(Boolean).slice(0, 3)).join(', ');
}

export function mapNominatim(raw: unknown): GeoResult[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : null;
  if (!list) throw new Error('Phản hồi không hợp lệ');
  const out: GeoResult[] = [];
  for (const item of list as Raw[]) {
    if (!item || typeof item !== 'object') continue;
    const lat = Number(item.lat), lng = Number(item.lon);
    if (typeof item.display_name !== 'string' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    out.push({ label: item.display_name, short: shortLabel(item, item.display_name), lat, lng, type: typeof item.type === 'string' ? item.type : null });
  }
  return out;
}

const HANOI_PARAMS = 'format=jsonv2&addressdetails=1&accept-language=vi&countrycodes=vn&viewbox=105.28,21.40,106.02,20.55&bounded=0';

export function createGeocoder(
  env: GeocodeEnv, fetchFn: FetchFn, limiter = createLimiter(1100), cache = createCache<GeoResponse>(200, 600_000),
) {
  const base = (env.GEOCODER_URL ?? '').trim().replace(/\/+$/, '');
  const userAgent = (env.GEOCODER_USER_AGENT ?? '').trim() || DEFAULT_UA;

  async function call(key: string, path: string): Promise<GeoResponse> {
    if (!base) return fail(DISABLED);
    const hit = cache.get(key);
    if (hit) return hit;
    try {
      const results = await limiter(async () => {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
        try {
          const res = await fetchFn(`${base}${path}`, { headers: { 'User-Agent': userAgent, Accept: 'application/json' }, signal: ctl.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return mapNominatim(await res.json());
        } finally { clearTimeout(timer); }
      });
      const ok: GeoResponse = { available: true, results, error: null };
      cache.set(key, ok); // chỉ lưu kết quả thành công
      return ok;
    } catch {
      return fail(FAILED);
    }
  }

  return {
    search: (q: string) => call(`s:${q.trim().toLowerCase()}`, `/search?${HANOI_PARAMS}&limit=8&q=${encodeURIComponent(q.trim())}`),
    reverse: (lat: number, lng: number) => call(`r:${lat.toFixed(5)},${lng.toFixed(5)}`, `/reverse?${HANOI_PARAMS}&zoom=18&lat=${lat}&lon=${lng}`),
  };
}
