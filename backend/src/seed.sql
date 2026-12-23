-- Serialize the emptiness check with concurrent seed runs and bin writes.
LOCK TABLE bins IN SHARE ROW EXCLUSIVE MODE;

WITH demo(area, code, name, lat, lng, fill) AS (
  VALUES
    ('Khu nhà C', 'DEMO-01', 'Lối vào nhà C1', 21.006910, 105.843170, 15),
    ('Khu nhà C', 'DEMO-02', 'Sân cạnh nhà C2', 21.006350, 105.842420, 26),
    ('Khu nhà C', 'DEMO-03', 'Lối đi cạnh nhà C3', 21.006530, 105.843720, 37),
    ('Khu nhà C', 'DEMO-04', 'Lối vào nhà C7', 21.005670, 105.844850, 48),
    ('Khu nhà D', 'DEMO-05', 'Lối đi cạnh nhà D2A', 21.004960, 105.842660, 57),
    ('Khu nhà D', 'DEMO-06', 'Hành lang ngoài D3–D5', 21.004570, 105.845060, 68),
    ('Khu thư viện', 'DEMO-07', 'Sân Thư viện Tạ Quang Bửu', 21.004540, 105.843920, 82),
    ('Khu thư viện', 'DEMO-08', 'Lối đi ven Hồ Tiền', 21.004290, 105.843270, 20),
    ('Khu ký túc xá', 'DEMO-09', 'Sân khu ký túc xá B6', 21.006490, 105.846250, 32),
    ('Khu thể thao', 'DEMO-10', 'Lối vào nhà thi đấu Bách Khoa', 21.003200, 105.846660, 46)
),
eligible AS (
  SELECT * FROM demo WHERE (NOT EXISTS (SELECT 1 FROM bins) OR current_setting('smartwaste.reseed_demo', true) = 'on')
    AND NOT EXISTS (SELECT 1 FROM bins WHERE bins.code = demo.code)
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

INSERT INTO collection_drop_point (id, name, lat, lng)
SELECT * FROM (VALUES
  (1, 'Điểm đổ demo C1', 21.006910, 105.843170),
  (2, 'Điểm đổ demo C7', 21.005670, 105.844850),
  (3, 'Điểm đổ demo D2A', 21.004960, 105.842660),
  (4, 'Điểm đổ demo Thư viện', 21.004540, 105.843920),
  (5, 'Điểm đổ demo Ký túc xá B6', 21.006490, 105.846250)
) AS demo(id, name, lat, lng)
WHERE NOT EXISTS (SELECT 1 FROM collection_drop_point)
ON CONFLICT (id) DO NOTHING;
