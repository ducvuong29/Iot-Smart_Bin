// Tách thông tin quản lý (không đụng ESP32) khỏi cấu hình thiết bị (đẩy xuống ESP32 qua MQTT retained).
export const CONFIG_FIELDS = [
  'height_cm', 'full_dist_cm', 'warn_pct', 'full_pct', 'period_s', 'sample_s', 'change_pct', 'jump_pct',
  'confirm_pct', 'tolerance_cm', 'drop_pct', 'source', 'status',
] as const;
export const MANAGEMENT_FIELDS = [
  'name', 'area_id', 'area_name', 'address', 'location_note', 'lat', 'lng', 'location_source', 'location_accuracy_m',
] as const;

type Rec = Record<string, unknown>;

// Có trường cấu hình nào khác đi không (so theo giá trị, 5 và "5" coi là như nhau)
export function configChanged(before: Rec, after: Rec): boolean {
  return CONFIG_FIELDS.some((k) => {
    const a = before[k], b = after[k];
    return typeof a === 'string' || typeof b === 'string' ? String(a) !== String(b) : a !== b;
  });
}

export function splitBinUpdate(body: Rec): { management: Rec; config: Rec } {
  const management: Rec = {}, config: Rec = {};
  for (const k of MANAGEMENT_FIELDS) if (body[k] !== undefined) management[k] = body[k];
  for (const k of CONFIG_FIELDS) if (body[k] !== undefined) config[k] = body[k];
  return { management, config };
}
