// Ảnh thùng: JPEG base64 tối đa 1,5 MB (cùng quy tắc với minh chứng nhiệm vụ; viết lại ở đây để đường quản lý không kéo theo mqtt.ts)
export const MAX_BIN_PHOTO_BYTES = 1_500_000;

export function parseJpegBase64(value: string): Buffer | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 !== 0) return null;
  const bytes = Buffer.from(value, 'base64');
  return bytes.length <= MAX_BIN_PHOTO_BYTES && bytes.length > 4 &&
    bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 && bytes.at(-2) === 255 && bytes.at(-1) === 217 ? bytes : null;
}
