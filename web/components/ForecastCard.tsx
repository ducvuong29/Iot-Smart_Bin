'use client';
import { fmtTime, type Forecast, type ForecastStatus } from '@/lib/api';

export type ForecastCardProps = { forecast: Forecast; fullPct?: number };

const TITLE: Record<ForecastStatus, string> = {
  OK: 'Dự báo đầy',
  FULL: 'Thùng đã đầy',
  INSUFFICIENT: 'Chưa đủ mẫu để dự báo',
  STALE: 'Dữ liệu đã cũ',
  FLAT: 'Mức đầy chưa tăng đáng kể',
  AWAITING_READING: 'Vừa thu gom, chờ số đo mới',
  NO_DATA: 'Chưa có dữ liệu',
};

const fmtRemaining = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} phút` : `${h.toFixed(1)} giờ`);

// Dự báo đầy: tốc độ (điểm phần trăm/giờ), thời điểm chạm ngưỡng đầy của thùng, số mẫu và khoảng dữ liệu đã dùng.
// Mỗi tình trạng không dự báo được có thông báo riêng, kèm lý do nguyên văn từ backend.
export function ForecastCard({ forecast, fullPct }: ForecastCardProps) {
  const { status, rate_pct_h: rate, eta, samples, span_minutes: span } = forecast;
  const threshold = fullPct === undefined ? 'ngưỡng đầy' : `ngưỡng đầy ${fullPct}%`;
  const hoursLeft = eta === null ? null : Math.max(0, (eta - Date.now()) / 3_600_000);
  return (
    <section aria-label="Dự báo đầy">
      <p><strong>{TITLE[status]}</strong></p>
      {status === 'OK' && (
        <dl>
          <dt>Tốc độ tăng</dt>
          <dd>{rate === null ? '—' : `${rate.toFixed(1)} điểm phần trăm/giờ`}</dd>
          <dt>Dự kiến chạm {threshold}</dt>
          <dd>{eta === null ? '—' : `${fmtTime(eta)}${hoursLeft === null ? '' : ` (còn ~${fmtRemaining(hoursLeft)})`}`}</dd>
        </dl>
      )}
      {status === 'FLAT' && rate !== null && <p>Tốc độ ước tính {rate.toFixed(1)} điểm phần trăm/giờ, chưa đủ để dự báo thời điểm đầy.</p>}
      {status === 'FULL' && <p>Mức đầy đã chạm {threshold}; cần thu gom.</p>}
      {status === 'AWAITING_READING' && <p>Chuỗi số đo cũ trước lần thu gom không được dùng lại.</p>}
      <p className="muted">{forecast.reason}</p>
      <p className="muted">
        {samples > 0
          ? `Dựa trên ${samples} mẫu${span === null ? '' : ` trải trong ${Math.round(span)} phút`}.`
          : 'Chưa có mẫu hợp lệ nào được dùng.'}
      </p>
    </section>
  );
}
