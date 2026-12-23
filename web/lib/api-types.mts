export type State = 'FULL' | 'WARN' | 'NORMAL' | 'UNKNOWN' | 'OFFLINE';
export type Source = 'REAL' | 'SIMULATED';
export type SourceFilter = 'real' | 'sim' | 'both';
export type Role = 'ADMIN' | 'COLLECTOR' | 'STUDENT';
export type LatLng = { lat: number; lng: number };
export type Paged<T> = { items: T[]; total: number; page: number; page_size: number };

export type ForecastStatus = 'OK' | 'FULL' | 'INSUFFICIENT' | 'STALE' | 'FLAT' | 'AWAITING_READING' | 'NO_DATA';
export type Forecast = {
  status: ForecastStatus;
  reason: string;                 // tiếng Việt, hiển thị nguyên văn (vd. "Chưa đủ mẫu: cần ít nhất 3 mẫu hợp lệ trải từ 10 phút")
  rate_pct_h: number | null;      // điểm phần trăm/giờ
  eta: number | null;             // epoch ms chạm ngưỡng đầy
  hours_to_full: number | null;
  samples: number; span_minutes: number | null;   // số mẫu và thời lượng dữ liệu dùng để ước tính
  since: number | null;           // epoch ms mẫu đầu của chuỗi (sau lần thu gần nhất, trong 24 giờ)
};
export type Bin = {
  id: number; code: string; name: string; area_id: number | null; area_name: string | null;
  address: string | null; location_note: string | null; location_source: 'GPS' | 'GEOCODE' | 'MANUAL_PIN' | null;
  location_accuracy_m: number | null; location_updated_at: string | null;
  lat: number | null; lng: number | null; has_photo: boolean;
  height_cm: number; full_dist_cm: number; warn_pct: number; full_pct: number; period_s: number; sample_s: number;
  change_pct: number; jump_pct: number; confirm_pct: number; tolerance_cm: number; drop_pct: number;
  source: Source; status: 'ACTIVE' | 'HIDDEN';
  fill_pct: number | null;          // null khi chưa có số đo HOẶC awaiting_reading (không bao giờ là 0% tạm)
  fill_at: string | null; awaiting_reading: boolean; last_seen: string | null; lid_open: boolean | null;
  last_quality: string | null; last_collected_at: string | null; last_collected_pct: number | null;
  full_since: string | null;        // lần đầu đạt ngưỡng đầy trong chu kỳ hiện tại (cho chế độ Khẩn cấp)
  connection: 'ONLINE' | 'OFFLINE' | 'UNKNOWN'; state: State; needs_collection: boolean; // FULL|WARN
  rate_pct_h: number | null; eta: number | null; forecast: Forecast; open_alerts: string[];
};
export type Area = { id: number; name: string; description: string; center_lat: number | null; center_lng: number | null; zoom: number | null; bin_count: number };

// ---- bộ lọc dùng chung (query string của mọi endpoint thống kê/nhật ký/xuất) ----
export type Preset = 'today' | 'yesterday' | '7d' | '30d' | 'custom';
export type CollectionFilterQuery = {
  preset?: Preset; from?: string; to?: string;     // from/to: YYYY-MM-DD, GIỜ VN, ngày kết thúc BAO GỒM; chỉ dùng khi preset=custom
  area?: string;                                    // area id | 'none' | bỏ trống = toàn Hà Nội
  bin?: string;                                     // bin id
  actor?: string;                                   // user id | 'auto' (không có người thực hiện)
  method?: string;                                  // 'AUTO_DETECT,BUTTON,MANUAL' (danh sách)
  source?: SourceFilter;                            // mặc định 'real' cho nhật ký/thống kê
  hour?: string;                                    // 0-23 giờ VN, bỏ trống = cả ngày
};
export type CollectionRow = {
  id: number; bin_id: number; bin_code: string; bin_name: string; collected_at: string;
  area_id: number | null; area_name: string | null; address: string | null; lat: number | null; lng: number | null;
  source: Source; snapshot: 'RECORDED' | 'LEGACY';
  method: 'AUTO_DETECT' | 'BUTTON' | 'MANUAL'; methods: string[];
  actor_id: number | null; actor_name: string | null;     // null = tự phát hiện, KHÔNG gán tên khi chưa có bằng chứng
  fill_before: number | null; fill_after: number | null; verification: 'PENDING' | 'VERIFIED';
  fill_after_source: 'EVENT' | 'NEXT_SAMPLE' | null;
  task_id: number | null; trip_id: number | null; has_task_photos: boolean; review_note: string | null;
};
export type CollectionList = Paged<CollectionRow> & { period: PeriodInfo };
export type PeriodInfo = { start: string; end: string; tz: string; first_day: string; last_day: string; days: number };

export type StatsSummary = {
  period: PeriodInfo; previous: PeriodInfo;
  totals: { events: number; bins_with_events: number; previous_events: number; delta_pct: number | null;
            by_source: { REAL: number; SIMULATED: number } };    // source=both: tách riêng từng nguồn
  per_day: { day: string; count: number }[];                      // lấp 0 cho ngày trống (khác "thiếu số đo")
  per_hour: { hour: number; count: number }[];
  by_area: { area_id: number | null; area: string; count: number }[];
  fill_before: { avg: number | null; samples: number };           // samples=0 -> avg null (không phải 0)
  interval_h: { avg: number | null; samples: number };           // giữa 2 lượt liên tiếp của cùng thùng
  reaction_h: { avg: number | null; samples: number; insufficient: number }; // chu kỳ thiếu mốc bị bỏ, đếm ở insufficient
  online: { online: number; total: number };                      // thùng ACTIVE theo bộ lọc, tại thời điểm xem
  fill_by_hour: { hour: number; avg_fill: number; samples: number }[];
  top_fast: { bin_id: number; code: string; name: string; rate_pct_h: number }[];   // tối đa 10
  state_distribution: Record<State, number>;
  data_quality: { pending_verification: number; missing_fill_before: number; legacy_snapshot: number };
};
export type HeatPoint = { lat: number; lng: number; count: number };
export type Heatmap = { unit: 'lượt thu gom'; points: HeatPoint[]; total: number; missing_location: number; period: PeriodInfo };

export type Overview = {
  filter: { area: string | null; source: SourceFilter }; updated_at: string;
  totals: { bins: number; needs_collection: number; offline: number; open_alerts: number; open_incidents: number;
            collected_today_events: number; collected_today_bins: number; missing_location: number };
  by_source: { REAL: Overview['totals']; SIMULATED: Overview['totals'] } | null;   // chỉ khi source=both
};

// ---- định tuyến ----
export type RouteMode = 'shortest' | 'urgent' | 'smart';
export type Vehicle = 'car' | 'walk' | 'cart';
export type VehicleInfo = { id: Vehicle; label: string; available: boolean; reason: string | null };
export type PlanRequest = { start: LatLng; end: LatLng; bin_ids: number[]; mode?: RouteMode; vehicle?: Vehicle; compare?: boolean };
export type UnreachableReason = 'NOT_AVAILABLE' | 'NO_COORDINATES' | 'UNREACHABLE' | 'FAR_FROM_ROAD';
export type Unreachable = { bin_id: number; code: string | null; name: string | null; reason: UnreachableReason; message: string };
export type ModeMetrics = { mode: RouteMode; order: number[]; distance_m: number; duration_s: number;
                            avg_arrival_full_s: number | null; max_arrival_full_s: number | null };   // thời gian tới các thùng FULL
export type PlanResponse = {
  mode: RouteMode; vehicle: Vehicle; vehicle_label: string; order: number[];
  optimality: 'EXACT' | 'HEURISTIC' | 'NOT_OPTIMIZED';   // EXACT chỉ khi shortest và <= 15 điểm trung gian
  exact: boolean; distance_m: number; duration_s: number;
  legs: { distance_m: number; duration_s: number }[]; path: [number, number][];
  unreachable: Unreachable[]; warnings: string[]; compare: ModeMetrics[] | null;
};
export type PlanError = { error: string; code: 'ROUTER_UNAVAILABLE' | 'VEHICLE_UNAVAILABLE' | 'TOO_MANY_STOPS' | 'NO_STOPS' | 'BAD_INPUT';
                          retryable: boolean; max_stops?: number; suggested_chunks?: number[][] };   // bin_ids chia sẵn, mỗi nhóm <= 98
export type TripStop = { id: number; seq: number; bin_id: number; bin_code: string; bin_name: string; lat: number | null; lng: number | null;
                         status: 'PENDING' | 'DONE' | 'SKIPPED' | 'INCIDENT'; reason: string | null; done_at: string | null };
export type Trip = { id: number; status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'; mode: RouteMode; vehicle: Vehicle;
                     created_by: number; assigned_to: number | null; assigned_name: string | null;
                     start: LatLng & { label: string }; end: LatLng & { label: string }; depot_id: number | null;
                     plan: PlanResponse | null; stops: TripStop[]; created_at: string; started_at: string | null; completed_at: string | null };
export type Depot = { id: number; name: string; address: string | null; lat: number; lng: number; active: boolean };

// ---- phản ánh ----
export type IncidentType = 'FULL' | 'DAMAGED' | 'LID_BROKEN' | 'ODOR' | 'OVERFLOW' | 'OTHER';
export type IncidentStatus = 'NEW' | 'ACKNOWLEDGED' | 'IN_PROGRESS' | 'DONE';
export type Incident = { id: number; bin_id: number; bin_code: string; bin_name: string; type: IncidentType; description: string;
  status: IncidentStatus; reporter_id: number; reporter_name: string; assignee_id: number | null; assignee_name: string | null;
  has_photo: boolean; created_at: string; updated_at: string;
  history: { from_status: IncidentStatus | null; to_status: IncidentStatus; actor_name: string; note: string | null; at: string }[] };

// ---- địa chỉ ----
export type GeoResult = { label: string; short: string; lat: number; lng: number; type: string | null };
export type GeoResponse = { available: boolean; results: GeoResult[]; error: string | null };   // luôn 200; available=false -> UI nhập tay + ghim tay
export type LocationWarning = { code: 'FAR_FROM_HANOI' | 'NEAR_DUPLICATE'; message: string; other_bin_id?: number };
export type LookupBin = Pick<Bin, 'id' | 'code' | 'name' | 'address' | 'location_note' | 'lat' | 'lng' | 'area_name' | 'state' | 'fill_pct' | 'has_photo'>;
