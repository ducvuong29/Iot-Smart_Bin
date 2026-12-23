'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';

export type BarDatum = { key: string; label: string; value: number | null; href?: string }; // null = không có số liệu (để trống, khác 0)
export type BarsProps = {
  data: BarDatum[];
  unit: string;                       // vd. "lượt thu gom"
  ariaLabel: string;
  onBarClick?: (d: BarDatum) => void; // mỗi cột là một <a>/nút để bấm bằng bàn phím
  layout?: 'vertical' | 'horizontal'; // vertical: theo thời gian; horizontal: danh sách có nhãn dài
  decimals?: number;
};

const BAR = 'var(--primary)';
const nf = (v: number | null, d: number) => v === null ? '—' : v.toLocaleString('vi-VN', { maximumFractionDigits: d });

// Biểu đồ cột SVG thuần, không thư viện. Mỗi cột là liên kết/nút (có nhãn đọc được), kèm bảng văn bản thay thế.
export function Bars({ data, unit, ariaLabel, onBarClick, layout = 'vertical', decimals = 0 }: BarsProps) {
  if (data.length === 0) return <p className="muted">Không có dữ liệu.</p>;
  const max = Math.max(1, ...data.map((d) => d.value ?? 0));
  const text = (d: BarDatum) => d.value === null ? `${d.label}: không có số liệu`
    : `${d.label}: ${nf(d.value, decimals)} ${unit}${d.href || onBarClick ? '. Bấm để xem chi tiết' : ''}`;
  const wrap = (d: BarDatum, node: ReactNode) => d.href
    ? <Link key={d.key} href={d.href} aria-label={text(d)}>{node}</Link>
    : onBarClick
      ? <g key={d.key} role="button" tabIndex={0} aria-label={text(d)} onClick={() => onBarClick(d)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onBarClick(d); } }}>{node}</g>
      : <g key={d.key} role="img" aria-label={text(d)}>{node}</g>;

  let chart: ReactNode;
  // Toạ độ logic rộng W, SVG co giãn theo bề rộng thẻ (không cuộn ngang, chữ giữ cỡ đọc được)
  if (layout === 'horizontal') {
    const rowH = 26; const W = 360; const labelW = 128; const barMax = W - labelW - 40;
    chart = (
      <svg viewBox={`0 0 ${W} ${data.length * rowH}`} width="100%" role="group" aria-label={ariaLabel} style={{ maxWidth: 560, display: 'block' }}>
        {data.map((d, i) => {
          const v = d.value ?? 0;
          return wrap(d, (
            <g className="bar-hit" transform={`translate(0 ${i * rowH})`}>
              <rect x={0} y={0} width={W} height={rowH} fill="transparent" />
              <text x={0} y={17} fontSize={12} fill="var(--text)">{d.label.length > 20 ? `${d.label.slice(0, 19)}…` : d.label}</text>
              <rect x={labelW} y={6} width={Math.max(v > 0 ? 2 : 0, (v / max) * barMax)} height={14} rx={3} fill={BAR} />
              <text x={labelW + (v / max) * barMax + 6} y={17} fontSize={12} fontWeight={600} fill="var(--text)">{nf(d.value, decimals)}</text>
            </g>
          ));
        })}
      </svg>
    );
  } else {
    const W = 360; const h = 150; const padB = 22; const padT = 16; const slot = W / data.length;
    const every = Math.max(1, Math.ceil(data.length / Math.floor(W / 34))); // nhãn trục cách nhau tối thiểu ~34 đơn vị
    const showValues = slot >= 20;
    chart = (
      <svg viewBox={`0 0 ${W} ${h + padB}`} width="100%" role="group" aria-label={ariaLabel} style={{ maxWidth: 640, display: 'block' }}>
        <line x1={0} x2={W} y1={h} y2={h} stroke="var(--line)" />
        {data.map((d, i) => {
          const bh = d.value === null ? 0 : (d.value / max) * (h - padT);
          return wrap(d, (
            <g className="bar-hit">
              <rect x={i * slot} y={0} width={slot} height={h + padB} fill="transparent" />
              {d.value !== null && <rect x={i * slot + slot * 0.15} y={h - bh} width={slot * 0.7} height={Math.max(bh, d.value > 0 ? 1 : 0)} rx={2} fill={BAR} />}
              {showValues && d.value !== null && d.value > 0 && (
                <text x={i * slot + slot / 2} y={h - bh - 4} fontSize={11} textAnchor="middle" fill="var(--text)">{nf(d.value, decimals)}</text>
              )}
              {i % every === 0 && <text x={i * slot + slot / 2} y={h + 15} fontSize={11} textAnchor="middle" fill="var(--muted)">{d.label}</text>}
            </g>
          ));
        })}
      </svg>
    );
  }
  return (
    <figure style={{ margin: 0 }}>
      {chart}
      <details>
        <summary className="muted">Xem dạng bảng</summary>
        <table>
          <caption className="sr-only">{ariaLabel}</caption>
          <thead><tr><th>Mục</th><th>{unit}</th></tr></thead>
          <tbody>{data.map((d) => <tr key={d.key}><td>{d.href ? <Link href={d.href}>{d.label}</Link> : d.label}</td><td>{nf(d.value, decimals)}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}
