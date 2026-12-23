-- Serialize the emptiness check with concurrent seed runs and bin writes.
LOCK TABLE bins IN SHARE ROW EXCLUSIVE MODE;

WITH demo(area, code, name, lat, lng, fill) AS (
  VALUES
    ('Đại Cồ Việt', 'DEMO-01', 'Cổng Đại Cồ Việt', 21.0067, 105.8425, 8),
    ('Đại Cồ Việt', 'DEMO-02', 'Lối đi Đại Cồ Việt', 21.0058, 105.8434, 24),
    ('Đại Cồ Việt', 'DEMO-03', 'Khu giảng đường', 21.0048, 105.8431, 36),
    ('Trong trường', 'DEMO-04', 'Sân trung tâm', 21.0042, 105.8422, 52),
    ('Trong trường', 'DEMO-05', 'Khu thư viện', 21.0038, 105.8414, 68),
    ('Trong trường', 'DEMO-06', 'Khu nhà học', 21.0031, 105.8426, 77),
    ('Trong trường', 'DEMO-07', 'Lối đi nội bộ', 21.0046, 105.8411, 84),
    ('Giải Phóng', 'DEMO-08', 'Lối ra Giải Phóng', 21.0055, 105.8406, 91),
    ('Giải Phóng', 'DEMO-09', 'Khu gửi xe', 21.0063, 105.8414, 97),
    ('Đại Cồ Việt', 'DEMO-10', 'Điểm chờ xe buýt', 21.0071, 105.8433, 16)
),
eligible AS (
  SELECT * FROM demo WHERE NOT EXISTS (SELECT 1 FROM bins)
),
new_areas AS (
  INSERT INTO areas (name)
  SELECT DISTINCT area FROM eligible
  WHERE NOT EXISTS (SELECT 1 FROM areas WHERE lower(name) = lower(eligible.area))
  RETURNING id, name
),
new_bins AS (
  INSERT INTO bins (area_id, code, name, lat, lng, source)
  SELECT COALESCE(
    (SELECT min(id) FROM areas WHERE lower(name) = lower(eligible.area)),
    (SELECT id FROM new_areas WHERE name = eligible.area)
  ), code, name, lat, lng, 'SIMULATED'
  FROM eligible
  RETURNING id, code, height_cm, full_dist_cm
)
INSERT INTO telemetry (bin_id, boot_id, seq, measured_at, received_at, distance_cm, fill_pct, rssi, battery_v, quality)
SELECT id, -1, sample.number, sample_time, sample_time,
  height_cm - (height_cm - full_dist_cm) * fill_pct / 100.0,
  fill_pct, -52 - demo.fill / 4, 4.1 - demo.fill / 200.0, 'OK'
FROM new_bins
JOIN demo USING (code)
CROSS JOIN generate_series(1, 6) AS sample(number)
CROSS JOIN LATERAL (
  SELECT now() - (6 - sample.number) * interval '15 minutes' AS sample_time,
    greatest(0, demo.fill - (6 - sample.number) * (1 + demo.fill / 20)) AS fill_pct
) AS reading;
