// Dịch vụ cập nhật thùng. Đường quản lý (tên, địa chỉ, ghim, khu vực) KHÔNG bao giờ gọi cổng MQTT;
// chỉ updateConfig đẩy cấu hình retained xuống ESP32, và chỉ khi một trường cấu hình thật sự đổi.
import { z } from 'zod';
import type { LocationWarning } from '../../../web/lib/api-types.mts';
import type { Bin } from '../state.ts';
import { configChanged } from './bin-config.ts';
import { checkLocation, validateCoords } from './location.ts';
import type { MqttGateway } from './types.ts';

export class HttpError extends Error {
  status: number; extra: Record<string, unknown>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status; this.extra = extra;
  }
}

export type BinRepo = {
  get(id: number): Promise<Bin | undefined>;
  others(excludeId: number): Promise<{ id: number; lat: number | null; lng: number | null }[]>; // thùng chưa xoá, trừ thùng đang sửa
  findOrCreateArea(name: string): Promise<number>;
  update(id: number, patch: Record<string, unknown>): Promise<Bin | undefined>;
};
export type Actor = { id: number };

// strict: khoá lạ (warn_pct, period_s, source, code...) bị từ chối
export const managementSchema = z.strictObject({
  name: z.string().trim().min(1, 'Tên thùng không được để trống').max(100).optional(),
  area_id: z.number().int().positive().nullable().optional(),
  area_name: z.string().trim().max(100).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  location_note: z.string().trim().max(500).nullable().optional(),
  lat: z.number().optional(), lng: z.number().optional(),
  location_confirmed: z.literal(true, 'Cần xác nhận vị trí').optional(),
  location_source: z.enum(['GPS', 'GEOCODE', 'MANUAL_PIN']).optional(),
  location_accuracy_m: z.number().min(0).max(100_000).nullable().optional(),
  acknowledge_warnings: z.boolean().optional(),
}).refine((b) => b.area_id === undefined || b.area_name === undefined, 'Chỉ gửi area_id hoặc area_name');

const configSchema = z.strictObject({
  height_cm: z.number().min(5).max(400).optional(),
  full_dist_cm: z.number().min(2).max(400).optional(),
  warn_pct: z.number().int().min(1).max(99).optional(),
  full_pct: z.number().int().min(2).max(100).optional(),
  period_s: z.number().int().min(10).max(3600).optional(),
  sample_s: z.number().int().min(2).max(3600).optional(),
  change_pct: z.number().min(1).max(50).optional(),
  jump_pct: z.number().min(5).max(100).optional(),
  confirm_pct: z.number().min(1).max(50).optional(),
  tolerance_cm: z.number().min(0).max(20).optional(),
  drop_pct: z.number().min(5).max(100).optional(),
  source: z.enum(['REAL', 'SIMULATED']).optional(),
  status: z.enum(['ACTIVE', 'HIDDEN']).optional(),
});

const BIN_RULES = 'Mốc rỗng phải xa hơn mốc đầy ít nhất 2 cm, ngưỡng sắp đầy nhỏ hơn ngưỡng đầy, chu kỳ đo không dài hơn chu kỳ gửi';
const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? 'Dữ liệu không hợp lệ';

export function makeBinService(deps: { repo: BinRepo; gateway: MqttGateway }) {
  const { repo, gateway } = deps;

  // Không nhận và không dùng gateway: sửa thông tin quản lý không bao giờ chạm tới thiết bị
  async function updateManagement(id: number, body: unknown, user: Actor): Promise<Bin> {
    const parsed = managementSchema.safeParse(body);
    if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
    const b = parsed.data;
    const before = await repo.get(id);
    if (!before) throw new HttpError(404, 'Không có thùng này');

    const patch: Record<string, unknown> = {};
    for (const k of ['name', 'address', 'location_note'] as const) if (b[k] !== undefined) patch[k] = b[k];
    if (b.area_id !== undefined) patch.area_id = b.area_id;
    else if (b.area_name !== undefined) patch.area_id = b.area_name ? await repo.findOrCreateArea(b.area_name) : null;

    const hasPin = b.lat !== undefined || b.lng !== undefined;
    if (hasPin) {
      if (b.lat === undefined || b.lng === undefined) throw new HttpError(400, 'Cần gửi đủ cả vĩ độ và kinh độ');
      const v = validateCoords(b.lat, b.lng);
      if (!v.ok) throw new HttpError(400, v.message);
      if (b.location_confirmed !== true) throw new HttpError(400, 'Cần xác nhận vị trí');
      const warnings: LocationWarning[] = checkLocation(b.lat, b.lng, await repo.others(id));
      if (warnings.length && !b.acknowledge_warnings) {
        throw new HttpError(409, warnings.map((w) => w.message).join(' '), { warnings }); // chưa lưu gì
      }
      Object.assign(patch, {
        lat: b.lat, lng: b.lng, location_source: b.location_source ?? 'MANUAL_PIN',
        location_accuracy_m: b.location_accuracy_m ?? null, location_updated_at: new Date(), location_updated_by: user.id,
      });
    } else if (b.location_source !== undefined || b.location_accuracy_m !== undefined) {
      throw new HttpError(400, 'Nguồn và độ chính xác chỉ gửi kèm toạ độ');
    }
    if (!Object.keys(patch).length) return before;
    // code và source (REAL/SIMULATED) không nằm trong patch nên giữ nguyên liên kết thiết bị
    const after = await repo.update(id, patch);
    if (!after) throw new HttpError(404, 'Không có thùng này');
    return after;
  }

  async function updateConfig(id: number, body: unknown): Promise<Bin> {
    const parsed = configSchema.safeParse(body);
    if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
    const before = await repo.get(id);
    if (!before) throw new HttpError(404, 'Không có thùng này');
    const merged = { ...before, ...parsed.data };
    if (!(merged.height_cm > merged.full_dist_cm + 2 && merged.warn_pct < merged.full_pct && merged.sample_s <= merged.period_s)) {
      throw new HttpError(400, BIN_RULES);
    }
    if (!configChanged(before, merged)) return before;
    const after = await repo.update(id, parsed.data);
    if (!after) throw new HttpError(404, 'Không có thùng này');
    gateway.publishConfig(after); // đúng một lần, chỉ khi cấu hình đổi
    return after;
  }

  return { updateManagement, updateConfig };
}
