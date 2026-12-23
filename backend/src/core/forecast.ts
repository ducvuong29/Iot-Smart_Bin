// Dự báo đầy kèm lý do bằng tiếng Việt (không bao giờ im lặng khi không đủ dữ liệu). Thuần, không CSDL.
import { fillRatePerHour, type Point } from '../analytics.ts';
import type { Forecast } from './types.ts';

export type Sample = { t: number; fill: number | null; quality: string; lid_open: boolean };

const DAY_MS = 86_400_000;
const MIN_SAMPLES_TEXT = 'Chưa đủ mẫu: cần ít nhất 3 mẫu hợp lệ trải từ 10 phút';

// Chỉ dùng mẫu OK, nắp đóng, có mức đầy, SAU lần thu gần nhất và trong 24 giờ (không dùng lại chuỗi cũ)
export function selectForecastPoints(samples: Sample[], lastCollectedAt: number | null, now: number): Point[] {
  const from = Math.max(now - DAY_MS, lastCollectedAt ?? -Infinity);
  return samples
    .filter((s) => s.quality === 'OK' && !s.lid_open && s.fill !== null && s.t > from && s.t <= now)
    .map((s) => ({ t: s.t, fill: s.fill as number }))
    .sort((a, b) => a.t - b.t);
}

const round1 = (x: number) => Math.round(x * 10) / 10;
const round2 = (x: number) => Math.round(x * 100) / 100;

function duration(hours: number): string {
  const totalMin = Math.round(hours * 60);
  const h = Math.floor(totalMin / 60), m = totalMin % 60;
  return h === 0 ? `${m} phút` : m === 0 ? `${h} giờ` : `${h} giờ ${m} phút`;
}

export function buildForecast(a: { samples: Point[]; fill: number | null; awaiting: boolean; fullPct: number; periodS: number; now: number }): Forecast {
  const { samples, now } = a;
  const span = samples.length >= 2 ? round1((samples.at(-1)!.t - samples[0].t) / 60_000) : null;
  const base = { rate_pct_h: null, eta: null, hours_to_full: null, samples: samples.length, span_minutes: span, since: samples[0]?.t ?? null };
  const result = (status: Forecast['status'], reason: string, extra: Partial<Forecast> = {}): Forecast => ({ ...base, status, reason, ...extra });

  if (a.awaiting) return result('AWAITING_READING', 'Chờ số đo mới sau lần thu gom gần nhất');
  if (a.fill === null) return result('NO_DATA', 'Chưa có số đo hợp lệ');

  const raw = fillRatePerHour(samples);
  const rate = raw === null ? null : round1(raw);
  if (a.fill >= a.fullPct) return result('FULL', 'Đã đạt ngưỡng đầy', { rate_pct_h: rate, eta: now, hours_to_full: 0 });
  if (rate === null) return result('INSUFFICIENT', MIN_SAMPLES_TEXT);
  if (now - samples.at(-1)!.t > 2 * a.periodS * 1000) return result('STALE', 'Mẫu cuối đã cũ (quá 2 chu kỳ gửi), chưa thể dự báo');
  if (rate <= 0.01) return result('FLAT', 'Mức đầy gần như không đổi nên chưa dự báo được', { rate_pct_h: rate });
  const hours = round2((a.fullPct - a.fill) / rate);
  return result('OK', `Dự kiến đầy sau khoảng ${duration(hours)} (tăng ${rate} %/giờ)`, {
    rate_pct_h: rate, hours_to_full: hours, eta: Math.round(now + hours * 3_600_000),
  });
}
