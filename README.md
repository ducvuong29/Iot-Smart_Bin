# Smart Waste

Dashboard theo dõi mức đầy, lịch sử của từng thùng và mức đầy trung bình theo khu vực. Bản demo có ba thùng mô phỏng và một mã dành cho ESP32.

## Chạy trên máy tính

Mở hai cửa sổ PowerShell trong thư mục `SmartWaste` của bản mã bạn nhận. Ở cửa sổ thứ nhất, cài thư viện và khởi động backend.

```powershell
python -m pip install -r requirements.txt
python app.py
```

Ở cửa sổ thứ hai, chạy chương trình giả lập.

```powershell
python simulator.py
```

Mở [dashboard](http://127.0.0.1:8000/). Sau vài giây, bảng sẽ hiện ba thùng đang gửi dữ liệu và thùng Sảnh A ở mức cần thu gom. Chọn từng thùng và khoảng **1 giờ** hoặc **24 giờ** để xem các mẫu trong khoảng đó. Di chuột trên đường để xem thời điểm và phần trăm của từng mẫu. Đường nét đứt đánh dấu ngưỡng thu gom. Flask phục vụ Chart.js từ `web/vendor/`. Dừng simulator khoảng 45 giây để kiểm tra trạng thái dữ liệu cũ. Khởi động lại server để kiểm tra lịch sử đã lưu.

Sau khi đổ rác, bấm **Xác nhận thu gom** ngay trên dòng của thùng ở **Thứ tự thu gom**. Flask ghi thời điểm vào SQLite, đưa mức đầy hiển thị về 0% và mở biểu đồ của thùng đó. Mốc xanh lam đánh dấu lúc thu gom, còn các số đo cũ vẫn nằm trong lịch sử. Mức đầy của thùng thật lấy theo số đo ESP32 tiếp theo. Thùng giả lập gửi 0% ở lượt kế tiếp rồi tăng dần và dừng ở 100% cho đến khi thu gom. Nếu simulator đang chạy lúc cập nhật mã, khởi động lại bằng `python simulator.py`.

### Thử mất kết nối và lỗi cảm biến

Dừng simulator đang chạy bằng `Ctrl+C`, rồi chạy:

```powershell
python simulator.py --offline demo-01 --sensor-error demo-02
```

**Sảnh A** (`demo-01`) gửi một số đo rồi ngừng liên lạc. Sau 45 giây dashboard hiện **Mất kết nối**. **Hành lang A** (`demo-02`) tiếp tục liên lạc nhưng báo **Lỗi cảm biến**, nên giờ liên lạc vẫn cập nhật trong khi giờ đo giữ nguyên. **Cổng B** tiếp tục gửi số đo bình thường. Chạy lại `python simulator.py` để cả ba thùng trở về chế độ bình thường.

## Dữ liệu đi qua hệ thống như thế nào?

```mermaid
flowchart LR
    A[HC-SR04] -->|Khoảng cách| B[Firmware ESP32]
    B -->|Wi-Fi · HTTP POST JSON| C[Flask API]
    S[Giả lập Python] -->|HTTP POST JSON| C
    C -->|Lưu và đọc số đo| D[(SQLite)]
    E[Web dashboard] -->|HTTP GET mỗi 3 giây| C
```

| API | Vai trò |
| --- | --- |
| `POST /api/telemetry` | Nhận JSON như `{"bin_id":"esp32-01","distance_cm":14}` và trả 201. Báo lỗi bằng `{"bin_id":"esp32-01","sensor_error":true}`, nhận 200 và chỉ cập nhật lần liên lạc. |
| `GET /api/bins` | Trả số đo mới nhất, trạng thái và thứ tự thu gom |
| `GET /api/bins/esp32-01/history` | Trả tối đa 30 mẫu gần nhất của thùng |
| `GET /api/bins/esp32-01/history?range=1h` | Trả số đo và các lần thu gom trong 1 giờ qua. Dùng `range=24h` để xem 24 giờ qua. |
| `POST /api/bins/esp32-01/collections` | Ghi một lần thu gom theo đồng hồ máy chủ. JSON có `event_id` gồm 32 ký tự hex thường. Gửi lại cùng mã và thùng sẽ nhận kết quả đã lưu. |

Backend đánh dấu thời điểm nhận và tính phần trăm từ hai mốc hiệu chuẩn của từng thùng. Với mốc rỗng 50 cm và mốc đầy 5 cm, khoảng cách 14 cm tương ứng 80%. Công thức là `100 × (mốc rỗng − khoảng cách) / (mốc rỗng − mốc đầy)`, giới hạn trong 0–100%.

Bảng ưu tiên xếp các thùng đang gửi theo mức đầy giảm dần và gắn nhãn cần thu gom từ 80%. Thẻ mức đầy cao nhất chỉ tính các thùng có số đo trong 45 giây gần nhất. Một cảm biến chỉ ước tính độ đầy theo chiều cao tại điểm đo.

## Nối ESP32 thật

### 1. Chuẩn bị và đấu dây

Sơ đồ dưới đây dùng ESP32 DevKit có GPIO 25 và 26, một HC-SR04 loại 5 V, dây nối, điện trở 1 kΩ và 2 kΩ, cùng cáp USB truyền dữ liệu. Ngắt nguồn khi đấu dây.

| Chân HC-SR04 | Nối vào |
| --- | --- |
| VCC | Chân 5 V của bo |
| GND | GND của bo |
| TRIG | GPIO 25 |
| ECHO | Qua điện trở 1 kΩ đến nút GPIO 26. Từ nút đó nối điện trở 2 kΩ xuống GND. |

Mạch chia áp hạ tín hiệu ECHO từ 5 V xuống khoảng 3,3 V trước khi vào ESP32. Gắn cảm biến hướng xuống bề mặt cần đo. [Hướng dẫn đấu ESP32 và HC-SR04](https://make.cs.umass.edu/uc/ultrasonic.html)

### 2. Mở backend trên mạng nội bộ

Cho bo và máy tính vào cùng mạng Wi-Fi có băng tần 2,4 GHz cho ESP32 DevKit. Dừng server cũ nếu đang chạy. Chạy các lệnh sau trong thư mục `SmartWaste`.

```powershell
python -m pip install -r requirements.txt
python app.py --host 0.0.0.0
```

Giữ terminal đó mở. Trong terminal khác, chạy `ipconfig` và lấy **IPv4 Address** của card Wi-Fi đang kết nối. Ví dụ, nếu IP là `192.168.1.10` thì URL gửi dữ liệu là `http://192.168.1.10:8000/api/telemetry`. `0.0.0.0` dùng khi khởi động Flask, còn ESP32 cần IP LAN cụ thể của máy tính. Trên một thiết bị khác cùng mạng, mở dashboard với IP thực để kiểm tra đường mạng trước khi nạp firmware. Dùng mạng lab tin cậy vì API demo nhận số đo qua HTTP và chưa có xác thực.

### 3. Cấu hình và nạp firmware

Trong Arduino IDE, cài gói **esp32 by Espressif Systems** qua Boards Manager. Mở [sketch](firmware/smart_waste_bin/smart_waste_bin.ino), chọn đúng board và cổng COM, ví dụ **ESP32 Dev Module** cho bo DevKit ESP32 thông dụng. [Hướng dẫn cài gói ESP32](https://docs.espressif.com/projects/arduino-esp32/en/latest/installing.html)

Trong PowerShell tại thư mục `SmartWaste`, tạo cấu hình nếu thư mục sketch chưa có `device-config.h`:

```powershell
$sketchDir = 'firmware/smart_waste_bin'
if (!(Test-Path -LiteralPath "$sketchDir/device-config.h")) {
    Copy-Item -LiteralPath "$sketchDir/device-config.h.example" -Destination "$sketchDir/device-config.h"
}
```

Mở `device-config.h` bằng trình soạn thảo. Điền tên và mật khẩu Wi-Fi cục bộ, đổi `TELEMETRY_URL` thành URL LAN ở bước 2, và giữ `BIN_ID` là `esp32-01` cho thùng đầu tiên. File này được Git bỏ qua. Khi bàn giao, gửi mã và file `.example` để người nhận điền cấu hình của họ. Sau đó nhấn **Verify** rồi **Upload** trong Arduino IDE.

### 4. Kiểm tra và hiệu chuẩn

Mở **Serial Monitor** ở **115200 baud**. Khi chạy thành công sẽ thấy dòng dạng `Distance 14.00 cm, HTTP 201`. Mở [dashboard](http://127.0.0.1:8000/), tìm dòng `esp32-01` và đưa một vật phẳng tới gần cảm biến. Mức đầy phải tăng khi khoảng cách giảm.

Khi ESP32 vẫn vào Wi‑Fi nhưng không nhận được tín hiệu ECHO hợp lệ, firmware gửi báo lỗi và in `Sensor error, HTTP 200`. Dashboard giữ lại lần đo hợp lệ gần nhất để đối chiếu. Thiết bị dừng liên lạc từ 45 giây trở lên sẽ hiện **Mất kết nối**.

Đo từ cảm biến đến đáy khi thùng rỗng và đến vạch bạn coi là đầy. Thay cặp `50, 5` của `esp32-01` trong `BINS` tại [app.py](app.py), rồi khởi động lại Flask. Khi thêm thùng, đăng ký mã riêng cùng hai mốc hiệu chuẩn và điền mã tương ứng trong cấu hình của bo mới.

| Hiện tượng | Kiểm tra |
| --- | --- |
| `Waiting for Wi-Fi` | Tên mạng, mật khẩu và mạng 2,4 GHz. |
| `No valid echo` | Dây TRIG/ECHO, GND chung và vật phản xạ trong khoảng đo. |
| Mã HTTP âm | Flask có đang chạy, IP LAN và cổng có đúng. Nếu thiết bị khác cũng không mở được dashboard qua IP LAN, kiểm tra tường lửa và mạng có chặn giao tiếp giữa thiết bị hay không. |
| HTTP 404 | Đường dẫn phải kết thúc bằng `/api/telemetry` và `BIN_ID` phải có trong danh sách thùng của backend. |

## Repo đọc trước

- Cách mô phỏng nhiều thùng, dashboard và ưu tiên thu gom. [mashalsoumya-cyber/Smart-Waste-Management](https://github.com/mashalsoumya-cyber/Smart-Waste-Management)
- Cách chia firmware, API và frontend khi ESP32 gửi HTTP. [Deepika150771/smart-bin](https://github.com/Deepika150771/smart-bin)
- Wokwi và firmware ESP32 nếu học MQTT. Khi dùng MQTT, ESP32 publish lên broker, backend subscribe để lưu vào SQLite, web tiếp tục đọc API. [PamudaUposath/iot-smart-waste-bin](https://github.com/PamudaUposath/iot-smart-waste-bin)
