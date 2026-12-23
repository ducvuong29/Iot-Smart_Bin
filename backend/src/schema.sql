-- Lược đồ theo mục VII của báo cáo. Chạy lại an toàn (IF NOT EXISTS) mỗi lần backend khởi động.
CREATE TABLE IF NOT EXISTS areas (
  id serial PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  center_lat double precision,
  center_lng double precision
);

CREATE TABLE IF NOT EXISTS bins (
  id serial PRIMARY KEY,
  area_id int REFERENCES areas(id),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Za-z0-9_-]{1,32}$'),  -- duy nhất trên mọi thùng, kể cả đã xoá
  name text NOT NULL,
  lat double precision,
  lng double precision,
  height_cm real NOT NULL DEFAULT 50,       -- H_rỗng: cảm biến -> đáy thùng
  full_dist_cm real NOT NULL DEFAULT 2,     -- H_đầy: cảm biến -> vạch đầy
  warn_pct int NOT NULL DEFAULT 30,
  full_pct int NOT NULL DEFAULT 80,
  period_s int NOT NULL DEFAULT 60,
  source text NOT NULL DEFAULT 'REAL' CHECK (source IN ('REAL', 'SIMULATED')),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'HIDDEN', 'DELETED')),
  image_url text,                           -- không còn dùng (giữ dữ liệu cũ)
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (height_cm > full_dist_cm + 2),
  CHECK (warn_pct < full_pct)
);
-- Tham số đo của từng thùng, sửa được trên trang Quản trị (thêm sau, nên dùng ALTER cho CSDL cũ)
ALTER TABLE bins ADD COLUMN IF NOT EXISTS sample_s int NOT NULL DEFAULT 10;       -- ESP32 đo mỗi bao nhiêu giây
ALTER TABLE bins ADD COLUMN IF NOT EXISTS change_pct real NOT NULL DEFAULT 5;    -- đổi từ ngần này % thì gửi ngay
ALTER TABLE bins ADD COLUMN IF NOT EXISTS jump_pct real NOT NULL DEFAULT 30;     -- nhảy từ ngần này % mà nắp không mở thì chờ xác nhận
ALTER TABLE bins ADD COLUMN IF NOT EXISTS confirm_pct real NOT NULL DEFAULT 5;   -- mẫu sau lệch dưới ngần này % thì xác nhận
ALTER TABLE bins ADD COLUMN IF NOT EXISTS tolerance_cm real NOT NULL DEFAULT 5;  -- gần hơn vạch đầy quá ngần này cm thì SUSPECT
ALTER TABLE bins ADD COLUMN IF NOT EXISTS drop_pct real NOT NULL DEFAULT 30;     -- giảm từ ngần này % thì server ghi nhận thu gom
-- Mặc định mới (CSDL tạo trước đó vẫn mang mặc định cũ): ngưỡng 30 / 80 %
ALTER TABLE bins ALTER COLUMN warn_pct SET DEFAULT 30;
ALTER TABLE bins ALTER COLUMN full_pct SET DEFAULT 80;
-- Mốc đầy mặc định 2 cm, sai số cho phép 5 cm
ALTER TABLE bins ALTER COLUMN full_dist_cm SET DEFAULT 2;
ALTER TABLE bins ALTER COLUMN tolerance_cm SET DEFAULT 5;
-- Xoá mềm: status DELETED + thời điểm xoá; giữ lịch sử, khôi phục được. Mã thùng đã xoá không được dùng lại
ALTER TABLE bins ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE bins DROP CONSTRAINT IF EXISTS bins_status_check;
ALTER TABLE bins ADD CONSTRAINT bins_status_check CHECK (status IN ('ACTIVE', 'HIDDEN', 'DELETED'));
-- CSDL từng dùng index một phần (chỉ thùng chưa xoá): trả lại ràng buộc duy nhất trên mọi thùng
DROP INDEX IF EXISTS bins_code_live;
CREATE UNIQUE INDEX IF NOT EXISTS bins_code_key ON bins (code);

CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('ADMIN', 'COLLECTOR', 'STUDENT'));

CREATE TABLE IF NOT EXISTS collection_drop_point (
  id int PRIMARY KEY,
  name text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL
);

ALTER TABLE collection_drop_point DROP CONSTRAINT IF EXISTS collection_drop_point_id_check;

CREATE TABLE IF NOT EXISTS collection_tasks (
  id serial PRIMARY KEY,
  bin_id int NOT NULL REFERENCES bins(id),
  status text NOT NULL CHECK (status IN ('OFFERED', 'CLAIMED', 'REVIEW', 'COLLECTOR', 'APPROVED', 'COLLECTED', 'CANCELLED')),
  offered_at timestamptz NOT NULL DEFAULT now(),
  offer_until timestamptz NOT NULL DEFAULT (now() + interval '5 minutes'),
  student_id int REFERENCES users(id),
  drop_point jsonb,
  submitted_at timestamptz,
  clean_photo bytea,
  disposal_photo bytea,
  review_note text
);
CREATE UNIQUE INDEX IF NOT EXISTS collection_tasks_one_open ON collection_tasks(bin_id)
  WHERE status IN ('OFFERED', 'CLAIMED', 'REVIEW', 'COLLECTOR');
CREATE INDEX IF NOT EXISTS collection_tasks_student ON collection_tasks(student_id, id DESC);

CREATE TABLE IF NOT EXISTS telemetry (
  id bigserial PRIMARY KEY,
  bin_id int NOT NULL REFERENCES bins(id),
  boot_id bigint NOT NULL,
  seq bigint NOT NULL,
  measured_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  distance_cm real,
  fill_pct real,
  lid_open boolean NOT NULL DEFAULT false,
  rssi int,
  battery_v real,
  quality text NOT NULL CHECK (quality IN ('OK', 'SUSPECT')),
  UNIQUE (bin_id, boot_id, seq)               -- chống lưu trùng khi thiết bị gửi lại
);
CREATE INDEX IF NOT EXISTS telemetry_bin_time ON telemetry (bin_id, measured_at DESC);

CREATE TABLE IF NOT EXISTS collection_events (
  id serial PRIMARY KEY,
  bin_id int NOT NULL REFERENCES bins(id),
  user_id int REFERENCES users(id),
  collected_at timestamptz NOT NULL,
  fill_before real,
  fill_after real,
  method text NOT NULL CHECK (method IN ('AUTO_DETECT', 'BUTTON', 'MANUAL'))
);
CREATE INDEX IF NOT EXISTS collection_bin_time ON collection_events (bin_id, collected_at DESC);

CREATE TABLE IF NOT EXISTS alerts (
  id serial PRIMARY KEY,
  bin_id int NOT NULL REFERENCES bins(id),
  type text NOT NULL CHECK (type IN ('WARN', 'FULL', 'OFFLINE', 'SENSOR_FAULT', 'DROP')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by int REFERENCES users(id)
);
-- Mỗi thùng chỉ có một cảnh báo đang mở cho mỗi loại
CREATE UNIQUE INDEX IF NOT EXISTS alerts_one_open ON alerts (bin_id, type) WHERE resolved_at IS NULL;
-- Thêm loại cảnh báo DROP (mức đầy giảm mà chưa đủ để là thu gom) cho CSDL tạo trước đó
ALTER TABLE alerts DROP CONSTRAINT IF EXISTS alerts_type_check;
ALTER TABLE alerts ADD CONSTRAINT alerts_type_check CHECK (type IN ('WARN', 'FULL', 'OFFLINE', 'SENSOR_FAULT', 'DROP'));
-- Số liệu gây ra cảnh báo (vd. mức đầy trước/sau khi giảm bất thường, các số đo không hợp lệ)
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS detail text;

-- ===== Smart Bin Hà Nội (23/12/2026) =====
-- Thông tin quản lý của thùng (sửa không đụng cấu hình ESP32)
ALTER TABLE bins ADD COLUMN IF NOT EXISTS address text;
ALTER TABLE bins ADD COLUMN IF NOT EXISTS location_note text;
ALTER TABLE bins ADD COLUMN IF NOT EXISTS location_source text;            -- GPS | GEOCODE | MANUAL_PIN
ALTER TABLE bins ADD COLUMN IF NOT EXISTS location_accuracy_m real;
ALTER TABLE bins ADD COLUMN IF NOT EXISTS location_updated_at timestamptz;
ALTER TABLE bins ADD COLUMN IF NOT EXISTS location_updated_by int REFERENCES users(id);
ALTER TABLE bins DROP CONSTRAINT IF EXISTS bins_location_source_check;
ALTER TABLE bins ADD CONSTRAINT bins_location_source_check CHECK (location_source IS NULL OR location_source IN ('GPS','GEOCODE','MANUAL_PIN'));
UPDATE bins SET lat = NULL, lng = NULL WHERE (lat IS NULL) <> (lng IS NULL);  -- nửa cặp toạ độ cũ: PG kiểm tra CHECK NOT VALID khi UPDATE nên phải chuẩn hoá trước
ALTER TABLE bins DROP CONSTRAINT IF EXISTS bins_latlng_check;
ALTER TABLE bins ADD CONSTRAINT bins_latlng_check CHECK ((lat IS NULL) = (lng IS NULL)) NOT VALID;  -- NOT VALID: không đụng dữ liệu cũ
CREATE TABLE IF NOT EXISTS bin_photos (
  bin_id int PRIMARY KEY REFERENCES bins(id), mime text NOT NULL DEFAULT 'image/jpeg', data bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by int REFERENCES users(id));
ALTER TABLE areas ADD COLUMN IF NOT EXISTS zoom smallint;                  -- mức thu phóng khi chọn khu vực (tùy chọn)

-- Sự kiện thu gom: ảnh chụp (snapshot) tại thời điểm ghi nhận. NULL snapshot_at = bản ghi cũ (thiếu dữ liệu)
ALTER TABLE collection_events ADD COLUMN IF NOT EXISTS area_id int REFERENCES areas(id);
ALTER TABLE collection_events ADD COLUMN IF NOT EXISTS area_name text;
ALTER TABLE collection_events ADD COLUMN IF NOT EXISTS address text;
ALTER TABLE collection_events ADD COLUMN IF NOT EXISTS lat double precision;
ALTER TABLE collection_events ADD COLUMN IF NOT EXISTS lng double precision;
ALTER TABLE collection_events ADD COLUMN IF NOT EXISTS source text;
ALTER TABLE collection_events ADD COLUMN IF NOT EXISTS snapshot_at timestamptz;
ALTER TABLE collection_events DROP CONSTRAINT IF EXISTS collection_events_source_check;
ALTER TABLE collection_events ADD CONSTRAINT collection_events_source_check CHECK (source IS NULL OR source IN ('REAL','SIMULATED'));
ALTER TABLE collection_events ADD COLUMN IF NOT EXISTS methods text[] NOT NULL DEFAULT '{}';  -- mọi phương thức đã ghi nhận lượt này
UPDATE collection_events SET methods = ARRAY[method] WHERE cardinality(methods) = 0;          -- chạy lại an toàn
ALTER TABLE collection_events ADD COLUMN IF NOT EXISTS confirmed_by int REFERENCES users(id); -- người xác nhận tay khi gộp vào lượt tự phát hiện
ALTER TABLE collection_events ADD COLUMN IF NOT EXISTS task_id int REFERENCES collection_tasks(id);
ALTER TABLE collection_events ADD COLUMN IF NOT EXISTS trip_id int;       -- khóa ngoại thêm sau khi có bảng trips
CREATE INDEX IF NOT EXISTS collection_time ON collection_events (collected_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS collection_area_time ON collection_events (area_id, collected_at);

-- Điểm tập kết của chuyến (KHÁC collection_drop_point của nhiệm vụ sinh viên)
CREATE TABLE IF NOT EXISTS depots (
  id serial PRIMARY KEY, name text NOT NULL, address text, lat double precision NOT NULL, lng double precision NOT NULL,
  active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS trips (
  id serial PRIMARY KEY,
  status text NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED','IN_PROGRESS','COMPLETED','CANCELLED')),
  mode text NOT NULL DEFAULT 'shortest' CHECK (mode IN ('shortest','urgent','smart')),
  vehicle text NOT NULL DEFAULT 'car' CHECK (vehicle IN ('car','walk','cart')),
  created_by int NOT NULL REFERENCES users(id), assigned_to int REFERENCES users(id),
  start_lat double precision NOT NULL, start_lng double precision NOT NULL, start_label text NOT NULL DEFAULT '',
  end_lat double precision NOT NULL, end_lng double precision NOT NULL, end_label text NOT NULL DEFAULT '',
  depot_id int REFERENCES depots(id),
  plan jsonb,                       -- PlanResponse gần nhất (path, legs, distance_m, duration_s, optimality, unreachable)
  distance_m real, duration_s real,
  created_at timestamptz NOT NULL DEFAULT now(), started_at timestamptz, completed_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS trip_stops (
  id serial PRIMARY KEY, trip_id int NOT NULL REFERENCES trips(id) ON DELETE CASCADE, seq int NOT NULL,
  bin_id int NOT NULL REFERENCES bins(id),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','DONE','SKIPPED','INCIDENT')),
  reason text, done_at timestamptz, done_by int REFERENCES users(id), collection_event_id int REFERENCES collection_events(id),
  bin_code text NOT NULL, bin_name text NOT NULL, lat double precision, lng double precision,   -- snapshot của điểm dừng
  UNIQUE (trip_id, bin_id));
CREATE INDEX IF NOT EXISTS trip_stops_trip ON trip_stops (trip_id, seq);
CREATE INDEX IF NOT EXISTS trips_assignee ON trips (assigned_to, status);
ALTER TABLE collection_events DROP CONSTRAINT IF EXISTS collection_events_trip_fk;
ALTER TABLE collection_events ADD CONSTRAINT collection_events_trip_fk FOREIGN KEY (trip_id) REFERENCES trips(id) NOT VALID;

-- Phản ánh sự cố (CAP-8), tách khỏi alerts (cảm biến)
CREATE TABLE IF NOT EXISTS incident_reports (
  id serial PRIMARY KEY, bin_id int NOT NULL REFERENCES bins(id), reporter_id int NOT NULL REFERENCES users(id),
  type text NOT NULL CHECK (type IN ('FULL','DAMAGED','LID_BROKEN','ODOR','OVERFLOW','OTHER')),
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW','ACKNOWLEDGED','IN_PROGRESS','DONE')),
  assignee_id int REFERENCES users(id), photo bytea,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS incident_status ON incident_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS incident_bin ON incident_reports (bin_id, created_at DESC);
CREATE TABLE IF NOT EXISTS incident_history (
  id serial PRIMARY KEY, report_id int NOT NULL REFERENCES incident_reports(id) ON DELETE CASCADE,
  from_status text, to_status text NOT NULL, actor_id int NOT NULL REFERENCES users(id), note text,
  at timestamptz NOT NULL DEFAULT now());
