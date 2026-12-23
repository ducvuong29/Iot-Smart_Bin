export const PHOTO_LABELS = {
  clean: 'Thùng đã đổ và sạch',
  disposal: 'Rác đã đổ đúng điểm quy định',
} as const;

export type Photos = Record<keyof typeof PHOTO_LABELS, string>;

export async function readPhoto(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1440 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
  } finally {
    bitmap.close();
  }
}

export function demoPhoto(kind: keyof Photos) {
  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = 490;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e8eee4';
  ctx.fillRect(0, 0, 800, 490);
  ctx.fillStyle = '#44604c';
  ctx.fillRect(230, 110, 340, 190);
  ctx.fillStyle = '#172a23';
  ctx.fillRect(250, 128, 300, 152);
  if (kind === 'disposal') {
    ctx.fillStyle = '#946c38';
    ctx.fillRect(285, 184, 235, 73);
    ctx.fillStyle = '#d6b37c';
    ctx.fillRect(299, 186, 77, 51);
    ctx.fillRect(427, 212, 80, 40);
  }
  ctx.fillStyle = '#1b2e24';
  ctx.font = 'bold 27px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(PHOTO_LABELS[kind], 400, 375);
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('ẢNH MÔ PHỎNG', 400, 417);
  return canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
}
