import argparse
import re
import sqlite3
import time
from contextlib import closing
from pathlib import Path

from flask import Flask, abort, jsonify, request


ROOT = Path(__file__).resolve().parent
STALE_SECONDS = 45
FULL_PERCENT = 80
HISTORY_SECONDS = {"1h": 3600, "24h": 86400}
LATEST_COLLECTION = """SELECT event_id, collected_at, last_reading_id FROM collections
                       WHERE bin_id = ? ORDER BY collected_at DESC, rowid DESC LIMIT 1"""
BINS = {
    "demo-01": ("Sảnh A", "Nhà A", "Mô phỏng", 50, 5),
    "demo-02": ("Hành lang A", "Nhà A", "Mô phỏng", 50, 5),
    "demo-03": ("Cổng B", "Nhà B", "Mô phỏng", 50, 5),
    "esp32-01": ("Thùng thử nghiệm", "Phòng lab", "ESP32", 50, 5),
}


def create_app(db_path=ROOT / "smartwaste.sqlite3"):
    app = Flask(__name__, static_folder="web", static_url_path="/assets")
    app.config["MAX_CONTENT_LENGTH"] = 1024

    def connect():
        db = sqlite3.connect(db_path)
        db.row_factory = sqlite3.Row
        return db

    with closing(connect()) as db:
        db.execute("PRAGMA journal_mode = WAL")
        db.executescript("""
            CREATE TABLE IF NOT EXISTS readings (
                id INTEGER PRIMARY KEY,
                bin_id TEXT NOT NULL,
                received_at INTEGER NOT NULL,
                distance_cm REAL NOT NULL,
                fill_percent INTEGER NOT NULL CHECK (fill_percent BETWEEN 0 AND 100)
            );
            CREATE INDEX IF NOT EXISTS readings_by_bin
            ON readings (bin_id, received_at DESC, id DESC);
            CREATE TABLE IF NOT EXISTS device_activity (
                bin_id TEXT PRIMARY KEY NOT NULL,
                last_contact_at INTEGER NOT NULL,
                sensor_error INTEGER NOT NULL CHECK (sensor_error IN (0, 1))
            );
            CREATE TABLE IF NOT EXISTS collections (
                event_id TEXT PRIMARY KEY NOT NULL,
                bin_id TEXT NOT NULL,
                collected_at INTEGER NOT NULL,
                last_reading_id INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS collections_by_bin
            ON collections (bin_id, collected_at, event_id);
        """)
        with db:
            db.execute("BEGIN IMMEDIATE")
            columns = {row["name"] for row in db.execute("PRAGMA table_info(collections)")}
            if "last_reading_id" not in columns:
                db.execute("ALTER TABLE collections ADD COLUMN last_reading_id INTEGER NOT NULL DEFAULT 0")
                db.execute("""
                    UPDATE collections SET last_reading_id = COALESCE((
                        SELECT MAX(id) FROM readings
                        WHERE readings.bin_id = collections.bin_id
                          AND readings.received_at <= collections.collected_at
                    ), 0)
                """)

    @app.errorhandler(400)
    @app.errorhandler(404)
    @app.errorhandler(409)
    @app.errorhandler(413)
    def api_error(error):
        return jsonify(error=error.description), error.code

    @app.get("/")
    def dashboard():
        return app.send_static_file("index.html")

    @app.post("/api/telemetry")
    def ingest():
        data = request.get_json(silent=True)
        if not isinstance(data, dict) or not isinstance(data.get("bin_id"), str):
            abort(400, "Cần JSON có bin_id và distance_cm hoặc sensor_error.")
        bin_id = data["bin_id"]
        if bin_id not in BINS:
            abort(404, "Mã thùng chưa được đăng ký.")

        distance = data.get("distance_cm")
        sensor_error = data.get("sensor_error", False)
        if not isinstance(sensor_error, bool) or (sensor_error and "distance_cm" in data):
            abort(400, "Báo lỗi cảm biến phải gửi sensor_error là true và không kèm khoảng cách.")
        if not sensor_error and (type(distance) not in (int, float) or not 2 <= distance <= 400):
            abort(400, "Khoảng cách phải là số từ 2 đến 400 cm.")
        _, _, source, empty_cm, full_cm = BINS[bin_id]
        with closing(connect()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            if not sensor_error and source == "Mô phỏng":
                collection = db.execute(LATEST_COLLECTION, (bin_id,)).fetchone()
                if collection and data.get("collection_event_id") != collection["event_id"]:
                    abort(409, "Simulator cần đồng bộ lần thu gom mới nhất.")
            received_at = int(time.time())
            db.execute(
                """INSERT INTO device_activity (bin_id, last_contact_at, sensor_error)
                   VALUES (?, ?, ?) ON CONFLICT(bin_id) DO UPDATE SET
                       last_contact_at = excluded.last_contact_at,
                       sensor_error = excluded.sensor_error""",
                (bin_id, received_at, sensor_error),
            )
            if sensor_error:
                return jsonify(bin_id=bin_id, last_contact_at=received_at, sensor_error=True)

            fill = round(100 * max(0, min(1, (empty_cm - distance) / (empty_cm - full_cm))))
            db.execute(
                "INSERT INTO readings (bin_id, received_at, distance_cm, fill_percent) VALUES (?, ?, ?, ?)",
                (bin_id, received_at, distance, fill),
            )
        return jsonify(bin_id=bin_id, received_at=received_at, fill_percent=fill), 201

    @app.get("/api/bins")
    def bins():
        now = int(time.time())
        items = []
        with closing(connect()) as db, db:
            db.execute("BEGIN")
            for bin_id, (name, area, source, _, _) in BINS.items():
                latest = db.execute(
                    """SELECT id, received_at, fill_percent, distance_cm FROM readings
                       WHERE bin_id = ? ORDER BY received_at DESC, id DESC LIMIT 1""",
                    (bin_id,),
                ).fetchone()
                collection = db.execute(LATEST_COLLECTION, (bin_id,)).fetchone()
                awaiting_reading = collection is not None and (
                    latest is None or latest["id"] <= collection["last_reading_id"]
                )
                fill = 0 if awaiting_reading else latest["fill_percent"] if latest else None
                oldest = db.execute(
                    """SELECT received_at, fill_percent FROM readings
                       WHERE bin_id = ? AND received_at >= ?
                       ORDER BY received_at, id LIMIT 1""",
                    (bin_id, now - 86400),
                ).fetchone()
                activity = db.execute(
                    "SELECT last_contact_at, sensor_error FROM device_activity WHERE bin_id = ?",
                    (bin_id,),
                ).fetchone()
                last_contact_at = activity["last_contact_at"] if activity else (
                    latest["received_at"] if latest else None
                )
                if last_contact_at is None:
                    device_state = "never_seen"
                elif now - last_contact_at >= STALE_SECONDS:
                    device_state = "offline"
                elif activity and activity["sensor_error"]:
                    device_state = "sensor_error"
                else:
                    device_state = "online"
                online = device_state == "online"
                change = None
                if oldest and latest["received_at"] > oldest["received_at"]:
                    change = latest["fill_percent"] - oldest["fill_percent"]
                items.append({
                    "bin_id": bin_id,
                    "name": name,
                    "area": area,
                    "source": source,
                    "latest": dict(latest) if latest else None,
                    "last_contact_at": last_contact_at,
                    "device_state": device_state,
                    "fill_percent": fill,
                    "last_collection": dict(collection) if collection else None,
                    "awaiting_reading": awaiting_reading,
                    "online": online,
                    "needs_collection": online and fill >= FULL_PERCENT,
                    "change_24h_pp": change,
                })
        items.sort(key=lambda item: (
            not item["online"],
            -(item["fill_percent"] if item["fill_percent"] is not None else -1),
            item["bin_id"],
        ))
        return jsonify(bins=items, full_threshold=FULL_PERCENT)

    @app.post("/api/bins/<bin_id>/collections")
    def record_collection(bin_id):
        if bin_id not in BINS:
            abort(404, "Mã thùng chưa được đăng ký.")
        data = request.get_json(silent=True)
        event_id = data.get("event_id") if isinstance(data, dict) else None
        if not isinstance(event_id, str) or not re.fullmatch(r"[0-9a-f]{32}", event_id):
            abort(400, "Mã sự kiện thu gom không hợp lệ.")
        with closing(connect()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            created = db.execute(
                """INSERT INTO collections (event_id, bin_id, collected_at, last_reading_id)
                   VALUES (?, ?, ?, COALESCE((SELECT MAX(id) FROM readings WHERE bin_id = ?), 0))
                   ON CONFLICT(event_id) DO NOTHING""",
                (event_id, bin_id, int(time.time()), bin_id),
            ).rowcount
            event = db.execute(
                "SELECT event_id, bin_id, collected_at FROM collections WHERE event_id = ?",
                (event_id,),
            ).fetchone()
            if event["bin_id"] != bin_id:
                abort(409, "Mã sự kiện đã được dùng cho thùng khác.")
        return jsonify(dict(event)), 201 if created else 200

    @app.get("/api/bins/<bin_id>/history")
    def history(bin_id):
        if bin_id not in BINS:
            abort(404, "Mã thùng chưa được đăng ký.")
        period = request.args.get("range")
        if period is not None:
            if period not in HISTORY_SECONDS:
                abort(400, "Khoảng thời gian phải là 1h hoặc 24h.")
            end_at = int(time.time())
            start_at = end_at - HISTORY_SECONDS[period]
            with closing(connect()) as db, db:
                db.execute("BEGIN")
                points = db.execute(
                    """SELECT id, received_at, fill_percent, distance_cm FROM readings
                       WHERE bin_id = ? AND received_at BETWEEN ? AND ?
                       ORDER BY received_at, id""",
                    (bin_id, start_at, end_at),
                ).fetchall()
                collections = db.execute(
                    """SELECT event_id, collected_at, last_reading_id FROM collections
                       WHERE bin_id = ? AND collected_at BETWEEN ? AND ?
                       ORDER BY collected_at, event_id""",
                    (bin_id, start_at, end_at),
                ).fetchall()
            return jsonify(
                readings=[dict(row) for row in points],
                collections=[dict(row) for row in collections],
                start_at=start_at,
                end_at=end_at,
            )

        with closing(connect()) as db:
            points = db.execute(
                """SELECT received_at, fill_percent, distance_cm FROM readings
                   WHERE bin_id = ? ORDER BY received_at DESC, id DESC LIMIT 30""",
                (bin_id,),
            ).fetchall()
        return jsonify(readings=[dict(row) for row in reversed(points)])

    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--db", type=Path, default=ROOT / "smartwaste.sqlite3")
    args = parser.parse_args()
    create_app(args.db).run(host=args.host, port=args.port)
