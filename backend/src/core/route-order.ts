// Thứ tự thăm các thùng theo từng chế độ (khẩn cấp, thông minh) và các hàm phụ trợ cho bộ lập tuyến. Thuần, không I/O.
import type { LatLng } from './types.ts';

// Ma trận M: điểm 0 là điểm đầu, điểm cuối cùng là đích, các điểm ở giữa là thùng (chỉ số 1..n-2).
export type OrderBin = {
  index: number; id: number; state?: string; full_since?: Date | number | null; fill_pct?: number | null; eta?: number | null;
};
const HOUR = 3_600_000;
const ms = (v: Date | number | null | undefined) => (v === null || v === undefined ? null : v instanceof Date ? v.getTime() : v);

// Độ khẩn cấp trong [0,1]; thiếu thành phần nào thì thành phần đó tính 0 (thùng vẫn được giữ lại)
export function urgency(b: Omit<OrderBin, 'index' | 'id'>, now: number): number {
  const since = ms(b.full_since);
  const eta = b.eta ?? null;
  const fill = b.fill_pct ?? 0;
  const fullHours = since === null ? 0 : Math.min(Math.max((now - since) / HOUR, 0), 24);
  const etaPart = eta === null ? 0 : Math.max(0, 1 - Math.max((eta - now) / HOUR, 0) / 24);
  return 0.5 * (fill / 100) + 0.3 * (fullHours / 24) + 0.2 * etaPart;
}

// Khẩn cấp: ĐẦY trước (đầy lâu nhất lên đầu), rồi SẮP ĐẦY theo thời điểm dự báo đầy, còn lại theo độ khẩn; hoà thì theo id
export function urgentOrder(bins: OrderBin[], now: number): number[] {
  const rank = (b: OrderBin) => (b.state === 'FULL' ? 0 : b.state === 'WARN' ? 1 : 2);
  const key = (b: OrderBin) => {
    if (b.state === 'FULL') return ms(b.full_since) ?? Infinity;
    if (b.state === 'WARN') return b.eta ?? Infinity;
    return -urgency(b, now);
  };
  return [...bins]
    .sort((a, b) => rank(a) - rank(b) || key(a) - key(b) || (b.fill_pct ?? 0) - (a.fill_pct ?? 0) || a.id - b.id)
    .map((b) => b.index);
}

export type OrderEval = { distance: number; arrival: number[]; weighted: number; avgFull: number | null; maxFull: number | null };
// Đánh giá một thứ tự trên ma trận: arrival[k] là chi phí cộng dồn tới điểm order[k] (cùng đơn vị với M)
export function evaluateOrder(M: number[][], order: number[], urgencies: number[], fullIdx: number[] = []): OrderEval {
  const end = M.length - 1;
  const arrival: number[] = [];
  let pos = 0, acc = 0, weighted = 0;
  for (const i of order) {
    acc += M[pos][i];
    arrival.push(acc);
    weighted += acc * (1 + 4 * (urgencies[i] ?? 0));
    pos = i;
  }
  const distance = acc + M[pos][end];
  const full = order.map((i, k) => (fullIdx.includes(i) ? arrival[k] : null)).filter((x): x is number => x !== null);
  return {
    distance, arrival, weighted: weighted + 0.25 * distance,
    avgFull: full.length ? full.reduce((s, x) => s + x, 0) / full.length : null, maxFull: full.length ? Math.max(...full) : null,
  };
}

// Thông minh: giảm tổng (thời điểm tới × (1 + 4·độ khẩn)) + 0,25·tổng quãng đường. Bắt đầu từ các thứ tự gợi ý (seeds) và
// tham lam; cải thiện bằng 2-opt + Or-opt, đánh giá lại đầy đủ mỗi lần, dừng khi hết ngân sách thời gian. Không dùng ngẫu nhiên.
export function smartOrder(M: number[][], urg: number[], opts: { budgetMs?: number; seeds?: number[][] } = {}): number[] {
  const n = M.length - 2;
  if (n <= 1) return n === 1 ? [1] : [];
  const deadline = Date.now() + (opts.budgetMs ?? 400);
  const score = (o: number[]) => evaluateOrder(M, o, urg).weighted;
  const greedy: number[] = [];
  const left = new Set(Array.from({ length: n }, (_, i) => i + 1));
  let here = 0;
  while (left.size) {
    let pick = -1, pickCost = Infinity;
    for (const j of left) {
      const c = M[here][j] / (1 + 4 * (urg[j] ?? 0));
      if (c < pickCost) { pickCost = c; pick = j; }
    }
    greedy.push(pick); left.delete(pick); here = pick;
  }
  let best = greedy, bestScore = score(greedy);
  for (const s of opts.seeds ?? []) {
    const sc = score(s);
    if (sc < bestScore) { best = s; bestScore = sc; }
  }
  const improve = (start: number[]) => {
    let cur = start, curScore = score(cur), better = true;
    while (better && Date.now() < deadline) {
      better = false;
      const tryMove = (cand: number[]) => {
        const sc = score(cand);
        if (sc < curScore - 1e-9) { cur = cand; curScore = sc; better = true; return true; }
        return false;
      };
      outer: for (let i = 0; i < n - 1; i++) {
        for (let j = i + 1; j < n; j++) {
          if (tryMove([...cur.slice(0, i), ...cur.slice(i, j + 1).reverse(), ...cur.slice(j + 1)])) break outer; // 2-opt
        }
        if (Date.now() > deadline) break;
      }
      if (better) continue;
      outer2: for (let len = 1; len <= 3; len++) {
        for (let i = 0; i + len <= n; i++) {
          const seg = cur.slice(i, i + len), rest = [...cur.slice(0, i), ...cur.slice(i + len)];
          for (let k = 0; k <= rest.length; k++) {
            if (k === i) continue;
            if (tryMove([...rest.slice(0, k), ...seg, ...rest.slice(k)])) break outer2; // Or-opt
          }
        }
        if (Date.now() > deadline) break;
      }
    }
    return { order: cur, score: curScore };
  };
  const a = improve(best);
  return a.score < bestScore ? a.order : best;
}

// Điểm không tới được: thiếu đường từ điểm đầu tới thùng, hoặc từ thùng tới đích (null trong bảng OSRM)
export function partitionReachable(M: (number | null)[][]): { usable: number[]; unreachable: { index: number; reason: 'UNREACHABLE' }[] } {
  const end = M.length - 1;
  const usable: number[] = [], unreachable: { index: number; reason: 'UNREACHABLE' }[] = [];
  for (let i = 1; i < end; i++) {
    if (M[0][i] === null || M[i][end] === null || M[0][i] === undefined || M[i][end] === undefined) unreachable.push({ index: i, reason: 'UNREACHABLE' });
    else usable.push(i);
  }
  return { usable, unreachable };
}

const flat = (a: LatLng, b: LatLng) => {
  const dy = a.lat - b.lat, dx = (a.lng - b.lng) * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
  return dx * dx + dy * dy;
};
// Chia danh sách thành các nhóm <= max, mỗi nhóm gom các điểm gần nhau (láng giềng gần nhất), phủ đủ mỗi id đúng một lần
export function splitStops(ids: number[], positions: LatLng[], max = 98): number[][] {
  if (ids.length <= max) return ids.length ? [ids] : [];
  const size = Math.ceil(ids.length / Math.ceil(ids.length / max));
  const left = ids.map((_, i) => i);
  const chunks: number[][] = [];
  while (left.length) {
    // hạt giống: điểm cực tây (ổn định); rồi lần lượt thêm điểm gần nhất tới điểm vừa thêm
    left.sort((a, b) => positions[a].lng - positions[b].lng || positions[a].lat - positions[b].lat);
    const chunk = [left.shift()!];
    while (chunk.length < size && left.length) {
      const last = positions[chunk.at(-1)!];
      let bi = 0;
      for (let k = 1; k < left.length; k++) if (flat(last, positions[left[k]]) < flat(last, positions[left[bi]])) bi = k;
      chunk.push(left.splice(bi, 1)[0]);
    }
    chunks.push(chunk.map((i) => ids[i]));
  }
  return chunks;
}
