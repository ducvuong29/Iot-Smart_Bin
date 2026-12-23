'use client';
import qrcode from 'qrcode-generator';
import { useEffect, useMemo, useState } from 'react';

export type QrCodeProps = {
  code: string;   // mã thùng bất biến; QR mã hoá `${location.origin}/b/${code}`
  name?: string;  // in kèm nhãn
  size?: number;
};

// Khi in chỉ hiện nhãn QR (ẩn phần còn lại của trang)
const PRINT_CSS = `@media print {
  body * { visibility: hidden !important; }
  .qr-print, .qr-print * { visibility: visible !important; }
  .qr-print { position: fixed; left: 0; top: 0; width: 100%; padding: 24px; text-align: center; background: #fff; }
  .qr-print .qr-actions { display: none !important; }
}`;

// Mã QR dạng SVG, tạo ngay trên trình duyệt. QR chỉ chứa địa chỉ /b/<mã>, không cấp quyền gì thêm.
export function QrCode({ code, name, size = 180 }: QrCodeProps) {
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(location.origin), []);
  const url = `${origin}/b/${encodeURIComponent(code)}`;
  const svg = useMemo(() => {
    if (!origin) return '';
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }, [origin, url]);

  return (
    <div className="qr-print">
      <style>{PRINT_CSS}</style>
      <div role="img" aria-label={`Mã QR của thùng ${code}`} style={{ width: size, height: size, margin: '0 auto' }}
        dangerouslySetInnerHTML={{ __html: svg }} />
      <p style={{ margin: '8px 0 0', textAlign: 'center' }}>
        <strong>{code}</strong>{name ? <><br />{name}</> : null}
      </p>
      <p className="muted" style={{ textAlign: 'center', wordBreak: 'break-all' }}>{origin ? url : ''}</p>
      <div className="qr-actions row" style={{ justifyContent: 'center' }}>
        <button type="button" onClick={() => window.print()} disabled={!svg}>In mã QR</button>
      </div>
    </div>
  );
}
