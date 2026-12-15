import argparse
import json
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


SIMULATED_BINS = {"demo-01": 82, "demo-02": 24, "demo-03": 55}

parser = argparse.ArgumentParser()
parser.add_argument("--url", default="http://127.0.0.1:8000")
parser.add_argument("--once", action="store_true")
parser.add_argument("--offline", choices=SIMULATED_BINS, help="Send one reading, then stop reporting for this bin.")
parser.add_argument("--sensor-error", choices=SIMULATED_BINS, help="Keep reporting a sensor fault for this bin.")


def main():
    args = parser.parse_args()
    if args.offline and args.offline == args.sensor_error:
        parser.error("--offline and --sensor-error must use different bins.")
    base_url = args.url.rstrip("/")
    offline_started = False
    while True:
        try:
            with urlopen(base_url + "/api/bins", timeout=3) as response:
                bins = {item["bin_id"]: item for item in json.load(response)["bins"]}
        except (URLError, TimeoutError):
            print("Could not load bin status.", flush=True)
            if args.once:
                return 1
            time.sleep(5)
            continue
        for index, (bin_id, start) in enumerate(SIMULATED_BINS.items(), start=1):
            if bin_id == args.offline and offline_started:
                continue
            bin_status = bins[bin_id]
            if bin_id == args.sensor_error:
                payload = {"bin_id": bin_id, "sensor_error": True}
            else:
                current = bin_status["fill_percent"]
                if bin_status["awaiting_reading"]:
                    fill = 0
                else:
                    fill = start if current is None else min(100, current + index)
                collection = bin_status["last_collection"]
                payload = {
                    "bin_id": bin_id,
                    "distance_cm": 50 - 45 * fill / 100,
                    "collection_event_id": collection["event_id"] if collection else None,
                }
            request = Request(
                base_url + "/api/telemetry",
                data=json.dumps(payload).encode(),
                headers={"Content-Type": "application/json"},
            )
            try:
                with urlopen(request, timeout=3) as response:
                    result = json.load(response)
                status = "Sensor error reported." if bin_id == args.sensor_error else f"{result['fill_percent']}%"
                print(f"{bin_id}  {status}", flush=True)
                if bin_id == args.offline:
                    offline_started = True
                    print(f"{bin_id}  Paused telemetry for offline test.", flush=True)
            except (URLError, TimeoutError) as error:
                stale = isinstance(error, HTTPError) and error.code == 409
                message = "Collection changed. Will sync on the next update." if stale else "Telemetry could not be sent."
                print(f"{bin_id}  {message}", flush=True)
                if args.once:
                    return 1
        if args.once:
            return 0
        time.sleep(5)


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        pass
