// Gộp các ghi nhận thu gom của cùng một lần thu (nút, ứng dụng, mức đầy giảm). Thuần: SQL trong saveCollection chỉ lấy
// ứng viên trong cửa sổ và áp dụng kế hoạch trả về.

export type CollectionMethodName = 'AUTO_DETECT' | 'BUTTON' | 'MANUAL';
export type MergeCandidate = {
  id: number; collected_at: Date; methods: string[]; fill_after: number | null;
  user_id: number | null; confirmed_by: number | null;
};
export type Incoming = { at: Date; method: CollectionMethodName; fillAfter: number | null; userId: number | null };
export type MergePlan =
  | { action: 'merge'; target_id: number; patch: { fill_after: number | null; methods: string[]; confirmed_by: number | null; user_id: number | null } }
  | { action: 'create'; methods: string[] };

export function planCollection(candidates: MergeCandidate[], incoming: Incoming, opts: { windowMs: number; since: Date | null }): MergePlan {
  const at = incoming.at.getTime();
  const target = candidates
    .filter((c) => Math.abs(c.collected_at.getTime() - at) <= opts.windowMs && (opts.since === null || c.collected_at >= opts.since))
    .sort((a, b) => a.collected_at.getTime() - b.collected_at.getTime() || a.id - b.id)[0];
  if (!target) return { action: 'create', methods: [incoming.method] };

  const methods = target.methods.includes(incoming.method) ? target.methods : [...target.methods, incoming.method];
  // Đường hoàn tất nhiệm vụ (since != null) ghi người thực hiện vào user_id như trước.
  // Đường khác: xác nhận tay là bằng chứng -> confirmed_by; tự phát hiện/nút không bao giờ bịa tên (userId null).
  const user_id = opts.since !== null ? (incoming.userId ?? target.user_id) : target.user_id;
  const confirmed_by = opts.since === null && incoming.method === 'MANUAL' && incoming.userId !== null && target.user_id !== incoming.userId
    ? (target.confirmed_by ?? incoming.userId) : target.confirmed_by;
  return {
    action: 'merge', target_id: target.id,
    patch: { fill_after: target.fill_after ?? incoming.fillAfter, methods, confirmed_by, user_id },
  };
}

// Mức sau thu: ưu tiên giá trị ghi trong sự kiện, nếu không có thì lấy mẫu OK đầu tiên sau lúc thu; chưa có -> chờ xác minh
export function verificationOf(fillAfterEvent: number | null, nextSample: number | null) {
  if (fillAfterEvent !== null) return { verification: 'VERIFIED' as const, fill_after: fillAfterEvent, fill_after_source: 'EVENT' as const };
  if (nextSample !== null) return { verification: 'VERIFIED' as const, fill_after: nextSample, fill_after_source: 'NEXT_SAMPLE' as const };
  return { verification: 'PENDING' as const, fill_after: null, fill_after_source: null };
}
