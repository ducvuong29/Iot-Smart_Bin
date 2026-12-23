'use client';
import { type ComponentProps, useState } from 'react';

// Ô chọn tệp có chữ tiếng Việt: nút gốc của trình duyệt ("Choose File / No file chosen") bị ẩn nhưng vẫn nhận bàn phím.
// Đặt bên trong một <label> (bấm vào nhãn hay nút đều mở hộp chọn ảnh).
export function FileInput({ buttonText = 'Chọn ảnh', onChange, ...rest }: Omit<ComponentProps<'input'>, 'type'> & { buttonText?: string }) {
  const [name, setName] = useState('');
  return (
    <span className="file-pick">
      <input type="file" {...rest} onChange={(e) => { setName(e.currentTarget.files?.[0]?.name ?? ''); onChange?.(e); }} />
      <span className="btn" aria-hidden="true">{buttonText}</span>
      <span className="muted file-name" aria-hidden="true">{name || 'Chưa chọn ảnh'}</span>
    </span>
  );
}
