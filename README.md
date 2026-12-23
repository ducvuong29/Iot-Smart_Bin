# Smart Waste – quản lý thùng rác thông minh

Triển khai theo báo cáo bài 2 (nhóm 16): ESP32 + HC-SR04 → MQTT (Mosquitto) → Node.js → PostgreSQL → web Next.js.

Đặc tả và các quyết định đã thống nhất: [SYSTEM.md](SYSTEM.md).

```
smart-waste/
├─ hardware/wiring.svg        Sơ đồ đấu nối (mở bằng trình duyệt)
├─ firmware/smart_waste/      Code ESP32 (Arduino IDE)
├─ broker/                    Cấu hình Mosquitto, phân quyền (ACL), script tạo tài khoản
├─ backend/                   Node.js: nhận MQTT, lưu CSDL, cảnh báo, phân tích, REST + WebSocket
├─ web/                       Next.js: Tổng quan, Điều phối, Chuyến, Cảnh báo, Nhật ký, Thống kê, hồ sơ thùng (QR), Quản trị
├─ simulator/                 Python (tuỳ chọn): thùng mô phỏng chạy riêng, dùng tài khoản MQTT từng thùng
└─ danh-sach-cu-phap.md       Link, cổng, lệnh bật/tắt từng phần hạ tầng
```

## 1. Lắp phần cứng

Mở [hardware/wiring.svg](hardware/wiring.svg) và lắp theo sơ đồ.

| Linh kiện | Chân ESP32 | Ghi chú |
|---|---|---|
| HC-SR04 VCC / GND | VIN (5 V) / GND | Cấp nguồn qua cổng USB của ESP32 |
| HC-SR04 TRIG | **GPIO23** | Báo cáo ghi GPIO5, nhưng GPIO5 là chân khởi động nên đã đổi |
| HC-SR04 ECHO | GPIO18 | Qua R1 = 1,5 kΩ; điểm giữa nối R2 = 2,2 kΩ xuống GND (hạ 5 V → khoảng 3,0 V) |
| Reed switch (nắp) | GPIO27 + GND | Đóng khi nắp đóng; nam châm gắn trên nắp |
| Nút "đã thu" | GPIO26 + GND | Giữ nút khi cắm điện để mở lại trang cài đặt Wi-Fi |
| LED xanh / vàng / đỏ | GPIO25 / 33 / 32 | Mỗi LED qua điện trở 220 Ω (khoảng 5–6 mA), chân ngắn về GND |
| Đo pin 18650 (tuỳ chọn) | GPIO34 | Chia áp 2,2 kΩ / 2,2 kΩ; bật `HAS_BATTERY_DIVIDER` trong code |

Các chân đã né: GPIO0, 2, 5, 12, 15 (ảnh hưởng khởi động), GPIO6–11 (nối flash), GPIO1, 3 (Serial), GPIO34–39 chỉ đọc vào.

Trước khi cắm ESP32, đo điện áp ở điểm giữa R1–R2 khi cảm biến hoạt động: phải dưới 3,3 V (khoảng 3,0 V), không được 5 V.

**Tính điện trở (chỉ dùng các loại 100, 220, 680, 1,5 k, 2,2 kΩ):**
- **Cầu chia áp ECHO:** V = 5 × 2,2 / (1,5 + 2,2) ≈ 2,97 V. ESP32 hiểu mức cao từ khoảng 2,5 V và chịu tối đa 3,6 V, nên an toàn. Dòng qua cầu khoảng 1,4 mA. Không dùng 680 Ω + 1,5 kΩ vì cho ra 3,44 V, vượt 3,3 V.
- **LED 220 Ω ở 3,3 V:** đỏ và vàng (sụt áp khoảng 2,0 V) chạy khoảng 6 mA; xanh lá thường (khoảng 2,1 V) khoảng 5 mA. Nếu LED xanh lá loại rất sáng (sụt áp khoảng 3,0 V) bị mờ thì đổi sang 100 Ω, được khoảng 3 mA. Mỗi chân ESP32 nên dưới 20 mA, nên đều đạt.
- **Đo pin:** chỉ có nghĩa khi cấp nguồn bằng pin 18650 (sạc dự phòng luôn ra 5 V). Cầu 2,2 kΩ / 2,2 kΩ chia đôi điện áp (4,2 V → 2,1 V), nhưng tiêu hao liên tục khoảng 1 mA. Dùng sạc dự phòng hoặc adapter thì bỏ qua phần này.
- **Nút và reed switch:** không cần điện trở, code bật điện trở kéo lên có sẵn trong ESP32.

## 2. Cài phần mềm trên laptop (một lần)

Máy đã có Node.js 26, Python 3.13, Mosquitto 2.1 và Arduino IDE (lõi ESP32 4.0, thư viện ArduinoJson). Cần cài thêm **PostgreSQL**:

```powershell
winget install -e --id PostgreSQL.PostgreSQL.17
```

Trong lúc cài, đặt mật khẩu cho tài khoản `postgres` và ghi lại. Sau đó tạo CSDL:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -c "CREATE DATABASE smartwaste"
```

Lấy IP của laptop trong mạng Wi-Fi (dòng **IPv4 Address**), ESP32 và điện thoại sẽ dùng IP này:

```powershell
ipconfig
```

Mở tường lửa cho MQTT (1883), backend (4000) và web (3000). Chạy PowerShell **với quyền Administrator**:

```powershell
New-NetFirewallRule -DisplayName "Smart Waste" -Direction Inbound -Protocol TCP -LocalPort 1883,3000,4000 -Action Allow -Profile Private
```

Mạng Wi-Fi trên laptop cần ở chế độ **Private**. Laptop, ESP32 và điện thoại phải cùng một mạng **2.4 GHz**.

## 3. Chạy hệ thống

Mỗi bước chạy trong một cửa sổ PowerShell riêng và giữ cửa sổ mở.

### 3.1 MQTT broker

Windows có sẵn dịch vụ Mosquitto dùng cổng 1883. Nếu dịch vụ đang chạy, tắt nó (PowerShell Administrator):

```powershell
Stop-Service mosquitto
```

Tạo tài khoản MQTT: một cho backend, một cho mỗi thùng (**tên tài khoản = mã thùng**):

```powershell
cd smart-waste\broker
.\add-user.ps1 backend <mật-khẩu-backend>
.\add-user.ps1 BIN-01 <mật-khẩu-thùng-thật>
```

Thùng mô phỏng do backend tự chạy nên **không cần tài khoản MQTT**. Chỉ khi dùng script Python ở mục 3.7 mới cần tạo thêm, ví dụ `.\add-user.ps1 SIM-01 <mật-khẩu-mô-phỏng>`.

Nếu PowerShell chặn script, chạy một lần: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

Chạy broker:

```powershell
.\start.ps1
```

Thêm tài khoản mới sau này thì phải tắt broker (`Ctrl+C`) và chạy lại `start.ps1`.

### 3.2 Backend

```powershell
cd smart-waste\backend
copy .env.example .env
notepad .env
```

Sửa trong `.env`: mật khẩu PostgreSQL trong `DATABASE_URL`, `MQTT_PASSWORD` (mật khẩu backend ở bước trên), `JWT_SECRET` (chuỗi ngẫu nhiên ≥ 32 ký tự), `ADMIN_EMAIL`, `ADMIN_PASSWORD`. Các biến tuỳ chọn khác (đều có giá trị mặc định an toàn, xem `.env.example`):

| Biến | Việc | Mặc định |
|---|---|---|
| `GEOCODER_URL` | Dịch vụ tìm địa chỉ tương thích Nominatim (backend gọi hộ). Trống = tắt, form thùng nhập địa chỉ và ghim vị trí bằng tay | trống |
| `GEOCODER_USER_AGENT` | `User-Agent` gửi kèm; đặt tên chung của hệ thống, không ghi email hay tên cá nhân | `smart-bin-ha-noi/1.0` |
| `GEOCODER_MIN_INTERVAL_MS` | Giãn cách giữa hai lần gọi (Nominatim công cộng yêu cầu ≤ 1 lần/giây) | `1100` |
| `OSRM_URL` | Tìm đường ô tô | máy chủ thử nghiệm công khai |
| `OSRM_FOOT_URL`, `OSRM_CART_URL` | Tìm đường đi bộ / xe đẩy. Trống = phương tiện đó không dùng được (không tự chuyển sang ô tô) | trống |
| `EXPORT_MAX_ROWS` | Số dòng tối đa mỗi lần xuất nhật ký | `200000` |

Sau đó:

```powershell
npm install
npm start
```

Lần đầu chạy, backend tự tạo bảng và tài khoản quản trị. Nếu bảng `bins` trống, [seed.sql](backend/src/seed.sql) thêm 10 thùng mô phỏng tại các khu trong khuôn viên Bách khoa, kèm lịch sử đo và các mức đầy khác nhau. Dữ liệu đo tiếp tục cập nhật khi backend kết nối được Mosquitto. Kiểm tra logic phân tích: `npm test`.

### 3.3 Web

```powershell
cd smart-waste\web
npm install
npm run build
npm start
```

Mở `http://localhost:3000` trên laptop, hoặc `http://<IP-laptop>:3000` trên điện thoại. Đăng nhập bằng `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

### 3.4 Khai báo thùng trên web

Vào **Quản trị**, form thùng gồm thông tin quản lý (tên, khu vực, địa chỉ, vị trí, ảnh). Thùng mới dùng cấu hình thiết bị mặc định; sau khi thêm, khung **Cấu hình thiết bị** có hai nhóm: hiệu chuẩn và ngưỡng, thông số đo và gửi.
1. Thêm thùng `BIN-01`, nguồn **Thùng thật**, đặt vị trí (GPS, địa chỉ hoặc ghim bản đồ). Ô **Khu vực**: chọn khu vực có sẵn hoặc gõ tên mới (tự tạo).
2. Thêm các thùng nguồn **Mô phỏng** (mã bất kỳ, ví dụ `BIN-02`), có vị trí để hiện trên bản đồ. Backend tự sinh dữ liệu cho chúng.
3. Tạo tài khoản **Nhân viên thu gom** cho người dùng điện thoại.

Mã thùng thật phải trùng tên tài khoản MQTT, nếu không broker sẽ chặn. Mã thùng không được trùng với bất kỳ thùng nào, kể cả thùng đã xoá.
Mỗi dòng trong danh sách thùng có **Ẩn / Hiện lại** và **Xoá** (xoá mềm, giữ lịch sử); thùng đã xoá nằm ở mục "Thùng đã xoá", bấm **Khôi phục** để dùng lại.

Từ bản Smart Bin Hà Nội, hệ thống quản lý thùng trên toàn Hà Nội. Bản đồ mở sẵn ở khuôn viên HUST nhưng không bị giới hạn; nút **Bách khoa** / **Toàn Hà Nội** / **Vị trí của tôi** chỉ đổi khung nhìn. Thanh lọc ở đầu trang (khu vực, nguồn Thật / Mô phỏng / Cả hai) là bộ lọc thật; mặc định mỗi phiên là **Toàn Hà Nội + Thật**, nên thùng mô phỏng chỉ hiện khi chọn **Mô phỏng** hoặc **Cả hai**.

Các trang theo vai trò (menu trái, trên điện thoại là nút menu):

| Vai trò | Trang |
|---|---|
| Quản trị | **Tổng quan** (chỉ số, bản đồ + danh sách, tìm theo mã/tên/địa chỉ, "Thiếu vị trí"); **Điều phối** và **Chuyến thu gom**; **Cảnh báo** (tab Cảm biến, tab Phản ánh); **Nhiệm vụ**; **Nhật ký thu gom** (lọc, xuất CSV / Excel, In / Lưu PDF); **Thống kê** (biểu đồ, so kỳ trước, bản đồ nhiệt); **Quản trị** (thông tin thùng tách khỏi cấu hình thiết bị, khu vực, điểm tập kết, tài khoản) |
| Nhân viên thu gom | **Điều phối** (chọn thùng, chế độ tuyến, phương tiện), **Chuyến thu gom** (bắt đầu, xác nhận điểm dừng bằng tay hoặc quét QR, bỏ qua / báo sự cố kèm lý do, tính lại từ vị trí mới), **Cảnh báo**, **Nhiệm vụ**, hồ sơ thùng `/bins/[id]` |
| Sinh viên | **Nhiệm vụ** (như trước, vẫn trong HUST) kèm "Thùng gần nhất còn chỗ" và "Báo sự cố"; trang `/b/<mã thùng>` mở từ mã QR: hồ sơ công khai và form báo sự cố |

**Mã QR** của mỗi thùng nằm ở hồ sơ thùng (in được) và trỏ tới `/b/<mã>`; mã không đổi khi đổi tên thùng. Quét bằng ứng dụng camera của điện thoại (web không tự giải mã), phải đăng nhập. Nên in QR khi đang mở web bằng địa chỉ công khai chứ không phải `localhost`.

**Vị trí thùng:** trong **Quản trị**, nhóm thông tin thùng có "Dùng vị trí hiện tại" (GPS điện thoại, cần HTTPS, xem 3.8), "Tìm địa chỉ" (cần `GEOCODER_URL`) hoặc kéo ghim trên bản đồ, rồi bấm xác nhận. Cảnh báo khi ngoài Hà Nội hoặc cách thùng khác ≤ 10 m (vẫn lưu được nếu chọn "Vẫn lưu"). Sửa thông tin quản lý **không gửi gì xuống ESP32**; chỉ nhóm "Cấu hình thiết bị" mới gửi lại cấu hình.

**Tìm đường:** chế độ **Ngắn nhất** (mặc định, chính xác tới 15 điểm, trên đó là tìm gần đúng), **Khẩn cấp** (đầy lâu nhất trước) và **Thông minh** (chưa là mặc định); nút so sánh hiện số liệu của cả ba. Tối đa 98 thùng/tuyến (quá thì gợi ý chia nhóm). Thùng không có toạ độ hoặc không tới được được liệt kê riêng, không bị bỏ lặng.

### Thu gom trong khuôn viên HUST

**Đăng nhập demo.** Khi khởi tạo database local, backend nạp 10 thùng mô phỏng trong trường và 5 điểm đổ rác mô phỏng. Hai tài khoản demo chỉ được khởi tạo ngoài chế độ production.

| Vai trò | Email | Mật khẩu |
| --- | --- | --- |
| Admin | `ADMIN_EMAIL` trong `backend/.env` | `ADMIN_PASSWORD` trong `backend/.env` |
| Sinh viên | `svien@gmail.com` | `123` |
| Nhân viên thu gom | `nvien@gmail.com` | `123` |

**Bản đồ nhiệm vụ.** Trang **Nhiệm vụ** (sinh viên và nhân viên) dùng nền OpenStreetMap, có thể chọn tòa nhà để phóng tới vị trí và bấm **Toàn khuôn viên** để quay lại. Riêng bản đồ này vẫn giới hạn thao tác trong khu vực HUST và che phần ngoài ranh giới; các trang quản lý khác không bị giới hạn. Trên trang **Nhiệm vụ**, bấm **Xem trên bản đồ** để định vị thùng. Chấm đỏ là thùng cần thu gom, chấm xanh là điểm đổ rác. Sinh viên thấy vị trí sau khi nhận việc.

**Luồng demo từ lúc thùng đầy đến khi hoàn tất**

1. **Admin** vào **Nhiệm vụ** để xem 5 điểm đổ rác hoặc cập nhật điểm chính. Vào **Quản trị → Tài khoản** để tạo thêm người dùng. Trong danh sách thùng, chọn một thùng mô phỏng đang hoạt động trong khuôn viên, ví dụ `DEMO-03`, rồi bấm **Mô phỏng thùng đầy**. Thao tác này dùng được khi chưa kết nối MQTT.
2. **Sinh viên** thấy nhiệm vụ mới trong app khi thùng đang hoạt động trong HUST chạm ngưỡng đầy. Trong **5 phút**, người bấm **Nhận việc** thành công thấy vị trí thùng và điểm đổ rác gần nhất trong danh sách cấu hình.
3. **Sinh viên** gửi hai ảnh, một ảnh thùng đã đổ và sạch, một ảnh rác đã được đưa đến điểm đổ quy định. Với thùng mô phỏng, dùng **Chụp ảnh mô phỏng** ở từng ô.
4. **Admin** vào **Nhiệm vụ → Xem hai ảnh minh chứng** để duyệt hoặc ghi lý do yêu cầu gửi lại. Sau 5 lượt được duyệt, tài khoản sinh viên hiển thị **1 điểm rèn luyện mô phỏng**.
5. **Nhân viên thu gom** nhận nhiệm vụ trong app nếu hết 5 phút chưa có sinh viên nhận, hoặc sinh viên chọn **Chuyển cho nhân viên**. Mở **Nhiệm vụ**, xem vị trí thùng và bấm **Xác nhận đã thu gom** sau khi xử lý.

### 3.5 Nạp firmware ESP32

1. Arduino IDE → mở `firmware/smart_waste/smart_waste.ino`.
2. Chọn board **ESP32 Dev Module** và cổng COM.
3. Nhấn **Upload**. Mở **Serial Monitor** ở 115200 baud.
4. Lần đầu, ESP32 phát Wi-Fi `SmartWaste-xxxx` (mật khẩu `12345678`, đèn vàng nhấp nháy). Điện thoại nối vào, mở `http://192.168.4.1`, nhập:
   - Tên và mật khẩu Wi-Fi 2.4 GHz
   - IP laptop (từ `ipconfig`), cổng `1883`
   - Mã thùng `BIN-01` và mật khẩu MQTT của `BIN-01`
5. ESP32 khởi động lại, kết nối và gửi dữ liệu. Serial in dạng `d=32.4 cm fill=44.0 q=0 queue=0 wifi=1 mqtt=1`.

Muốn đổi Wi-Fi hoặc IP laptop: giữ nút "đã thu" trong lúc cắm điện.

### 3.6 Hiệu chuẩn thùng thật

Trên **Quản trị**, dòng `BIN-01`:
1. Thùng rỗng, nắp đóng → **Đo mốc rỗng**.
2. Đặt một tấm bìa phẳng ở vạch bạn coi là đầy, nắp đóng → **Đo mốc đầy**.

Backend lưu hai mốc và đẩy cấu hình xuống ESP32 (bản tin retained). Có thể nhập tay trong ô "Khoảng cách tới đáy khi rỗng / tới vạch đầy". Mốc đầy mặc định cách cảm biến 2 cm.

### 3.7 Thùng mô phỏng

Backend tự sinh dữ liệu cho **mọi thùng có nguồn "Mô phỏng"** đang dùng: chỉ cần thêm thùng trên trang Quản trị (chọn Nguồn = Mô phỏng), không cần tài khoản MQTT hay chạy script. Dữ liệu gồm mức đầy, khoảng cách, mở nắp bỏ rác, mẫu lỗi, sóng, pin, tự thu gom khi đầy. Trong `backend\.env`: `SIM_SPEED=30` (rác đầy nhanh gấp 30 lần), `SIMULATOR=off` để tắt.

Script Python bên dưới chỉ cần khi muốn thử tài khoản MQTT riêng từng thùng, mất kết nối hoặc lỗi cảm biến; **không chạy cùng mã thùng với bộ mô phỏng trong backend** (đặt `SIMULATOR=off` hoặc dùng mã khác):

```powershell
cd smart-waste\simulator
py -m pip install -r requirements.txt
py simulator.py --password <mật-khẩu-mô-phỏng> --speed 30
```

`--speed 30` cho rác đầy nhanh gấp 30 lần để demo. Thử lỗi:
- `--offline SIM-02 --offline-after 60`: SIM-02 im lặng sau 60 s → cảnh báo mất kết nối.
- `--fault SIM-03`: SIM-03 gửi mẫu SUSPECT → cảnh báo cảm biến bất thường.

Muốn mô phỏng gửi nhanh hơn 60 s/lần, sửa **Chu kỳ gửi** của thùng SIM trên trang Quản trị.

### 3.8 HTTPS để dùng GPS trên điện thoại

Nút **Dùng vị trí hiện tại** và **Vị trí của tôi** dùng GPS của trình duyệt, chỉ hoạt động trên **HTTPS** (hoặc `localhost`). Mở `http://<IP-laptop>:3000` trên điện thoại thì trình duyệt từ chối và web hiện thông báo, các phần còn lại vẫn dùng được (nhập địa chỉ, ghim tay). Có hai cách để thử trên điện thoại:

1. **Chạy thử:** `next dev` có cờ `--experimental-https` (đã kiểm tra trong tài liệu Next.js đi kèm `web/node_modules`; chỉ cho `next dev`, không cho `next start`). Từ thư mục `web`: `npx next dev -H 0.0.0.0 -p 3000 --experimental-https`. Next sinh chứng chỉ tự ký nên điện thoại sẽ báo không tin cậy, phải chọn tiếp tục; có thể đưa chứng chỉ riêng bằng `--experimental-https-key` và `--experimental-https-cert`.
2. **Dùng lâu dài:** đặt một reverse proxy (Caddy hoặc nginx) có chứng chỉ hợp lệ trước web cổng 3000, và cũng chuyển tiếp WebSocket `/ws` của backend (cổng 4000). Trang HTTPS tự nối `wss://<máy>:4000/ws`; nếu cổng 4000 chưa có TLS thì trình duyệt chặn và web chỉ tự làm mới mỗi 30 giây.

Chưa bật TLS cho Mosquitto (xem mục 6); HTTPS ở đây chỉ cho web.

## 4. Luồng dữ liệu

```
ESP32: mỗi 10 s (đổi được), nắp đóng → đo 5 lần lấy trung vị → kiểm tra (OK/SUSPECT) → tính mức đầy
  → gửi khi đến chu kỳ 60 s, mức đầy đổi ≥ 5%, qua ngưỡng hoặc đổi chất lượng
  → hàng đợi RAM 200 bản ghi, gửi QoS 1, chỉ xoá khi broker xác nhận (mất mạng vẫn đo, có mạng gửi bù)
Mosquitto: tài khoản + ACL theo thùng; LWT báo offline sau ~45 s mất liên lạc
Backend: kiểm tra schema → chống trùng UNIQUE(bin_id, boot_id, seq) → lưu → phát hiện thu gom / giảm bất thường
  → cảnh báo → báo web qua WebSocket; PUBACK chỉ gửi sau khi ghi CSDL xong
Web: REST (đăng nhập JWT) + WebSocket để tự cập nhật
```

| Chủ đề MQTT | Chiều | Nội dung |
|---|---|---|
| `smartwaste/bins/{mã}/telemetry` | thùng → server | `boot_id, seq, age_ms, distance_cm, fill_pct, lid_open, quality, rssi, battery_v, source` |
| `smartwaste/bins/{mã}/event` | thùng → server | Nút "đã thu": `{"type":"COLLECTION", boot_id, seq, age_ms}` |
| `smartwaste/bins/{mã}/status` | thùng → server | `online` / `offline` (LWT, retained) |
| `smartwaste/bins/{mã}/config` | server → thùng | `empty_cm, full_cm, warn_pct, full_pct, period_s, sample_s, change_pct, jump_pct, confirm_pct, tolerance_cm` (retained) |
| `smartwaste/bins/{mã}/cmd` | server → thùng | `ping`, `calibrate` (`target: empty/full`), `collected` (mô phỏng) |
| `smartwaste/bins/{mã}/reply` | thùng → server | Kết quả `ping` / `calibrate` |

**Quy tắc chính:**
- Mẫu **SUSPECT**: cảm biến không đo được, gần cảm biến hơn vạch đầy quá sai số cho phép (mặc định 5 cm) (xa hơn mốc rỗng thì tính 0%), hoặc mức đầy nhảy ≥ 30% mà nắp không mở. Mẫu nhảy được chấp nhận nếu mẫu kế tiếp xác nhận (lệch < 5%).
- **Thu gom**: mức đầy giảm ≥ 30% sau khi nắp mở, nút trên thùng, hoặc nút "Đã thu" trên web. Các ghi nhận trong 10 phút được gộp làm một, nên không bị đếm hai lần.
- **Cảnh báo**: sắp đầy ≥ 30%, đầy ≥ 80% (mặc định, đổi được theo từng thùng); mất kết nối (LWT, hoặc im lặng quá 2 chu kỳ); 3 mẫu SUSPECT liên tiếp khi nắp đóng; mức đầy giảm từ 5% tới dưới 30% (giảm bất thường).
- Mọi con số ở trên (chu kỳ đo, % gửi ngay, % nhảy, % xác nhận, sai số cm, % giảm tính là thu gom, ngưỡng) là cấu hình của từng thùng, sửa trên trang **Quản trị**, ESP32 nhận ngay không cần nạp lại.
- **Phân tích**: tốc độ đầy = hồi quy tuyến tính các mẫu OK từ lần thu gom gần nhất (tối đa 24 giờ); thời điểm dự kiến đầy; ưu tiên: đầy → sắp đầy → bình thường, cùng nhóm thì thùng sắp chạm ngưỡng sớm hơn đứng trước.
- **Thời điểm đo**: ESP32 không cần đồng hồ (không phụ thuộc Internet/NTP). Mỗi bản tin mang `age_ms` = tuổi của mẫu; server tính `measured_at = lúc nhận − age_ms`, nên mẫu gửi bù vẫn đúng giờ.

## 5. Kiểm chứng theo báo cáo

| Mã | Cách thử |
|---|---|
| F1, N1 | Đổ vật liệu tới 0/25/50/75/100% chiều cao, so với thước; mở nắp → Serial báo `q=2`, không lấy mẫu |
| F2, N3 | Tắt router 5 phút: Serial thấy `queue` tăng; bật lại → hàng đợi về 0, biểu đồ không bị hổng, không trùng |
| F3 | Sửa ngưỡng/chu kỳ trên Quản trị → Serial in `Cau hinh moi` |
| F4, N4 | Rút điện ESP32 → khoảng 45 s sau bản đồ chuyển "Mất kết nối" |
| F5, N2 | Đổ rác vượt 30%/80%, rút dây ECHO → cảnh báo hiện trên Tổng quan |
| F6 | Đổ rác 10 lần → trang chi tiết thùng đếm 10 lần thu gom |
| F7 | `npm test` trong backend (dữ liệu tốc độ biết trước), nút **Xuất CSV** |
| F8 | Thùng mô phỏng: thùng đầy/sắp đầy luôn ở đầu danh sách thu gom và trang Điều phối (sắp "Ưu tiên thu gom") |
| N5 | Thêm ≥ 10 thùng nguồn Mô phỏng trên Quản trị (đã chạy 25 thùng + BIN-01) |
| N6 | Chạy liên tục 168 giờ bằng adapter 5 V; xuất CSV để làm bằng chứng |

## 6. Khác với báo cáo và giới hạn

- **TRIG ở GPIO23** thay vì GPIO5 (GPIO5 là chân khởi động).
- **Chưa bật TLS/HTTPS** (rủi ro R6): đã có tài khoản và ACL riêng từng thùng, đăng nhập JWT, giới hạn đăng nhập sai. Chỉ chạy trong mạng LAN tin cậy; bật TLS trước khi đưa ra ngoài lab.
- Bảng `bins` thêm cột `period_s` cho chu kỳ gửi và các tham số đo; không dùng ảnh minh hoạ.
- **Tìm đường** (trang Điều phối) cần Internet và gửi tọa độ thùng tới máy chủ OSRM công khai (chỉ dùng cho thử nghiệm, ít lượt gọi); dùng lâu dài thì tự cài OSRM và đặt `OSRM_URL` trong `backend\.env`. Chưa tính kẹt xe, giờ cấm tải. Chế độ Ngắn nhất tối ưu tổng quãng đường; giữa hai điểm vẫn là đường OSRM coi là nhanh nhất. OSRM bắt mỗi điểm vào đường gần nhất, không cảnh báo điểm nằm xa đường. Đi bộ và xe đẩy mặc định **tắt**: cần một máy chủ OSRM có dữ liệu phù hợp (`OSRM_FOOT_URL`, `OSRM_CART_URL`).
- **Tìm địa chỉ** tắt cho tới khi đặt `GEOCODER_URL`. Máy chủ Nominatim công cộng cấm tự điền và chỉ cho lưu lượng nhỏ, nên dùng máy chủ riêng khi triển khai thật. Nền bản đồ OSM công cộng cũng không dành cho lưu lượng lớn.
- **Xuất báo cáo:** CSV (UTF-8 có BOM, mở được bằng Excel), Excel (`.xlsx`, hai trang "Nhật ký" và "Bộ lọc") và PDF bằng cách in trang `/history/print` rồi chọn "Lưu thành PDF" (tối đa 5 000 dòng, có thông báo khi bị cắt). Mỗi lần xuất tối đa `EXPORT_MAX_ROWS` dòng (đặt thấp hơn nếu xuất Excel chậm). Nhật ký, thống kê và xuất chỉ dành cho quản trị.
- **Chưa giới hạn tần suất** cho các điểm cuối của sinh viên (`/student`, `/incidents`), hàng đợi tìm địa chỉ, thống kê và xuất chạy đồng bộ; WebSocket chỉ phát mã thùng, không xác thực. Đủ cho mạng lab; thêm giới hạn và bộ nhớ đệm khi mở rộng.

**Chưa kiểm chứng ngoài thực địa (cần làm trước khi dựa vào):**
- Geocoder và đi bộ / xe đẩy: thử với dịch vụ thật, trên tuyến thật, rồi mới đặt biến môi trường.
- Chế độ Thông minh: so sánh với Ngắn nhất bằng nút so sánh trên dữ liệu thật rồi mới cân nhắc đổi mặc định.
- Excel: mở một file `.xlsx` xuất ra trong Excel và LibreOffice một lần.
- Cơ sở dữ liệu: khởi động backend hai lần trên bản sao dữ liệu thật để chắc `schema.sql` chạy lại an toàn.
- GPS trên điện thoại thật (cần HTTPS, mục 3.8).
- Nền bản đồ OpenStreetMap cần Internet; không có mạng thì các điểm vẫn hiện trên nền trống.
- Hàng đợi trên ESP32 nằm trong RAM: mất Wi-Fi thì giữ được (khoảng 200 bản ghi ≈ 3 giờ), mất điện thì mất phần chưa gửi.

## 7. Xử lý sự cố

| Hiện tượng | Kiểm tra |
|---|---|
| Serial `wifi=0` | Tên/mật khẩu Wi-Fi, mạng 2.4 GHz. Giữ nút khi cắm điện để nhập lại |
| `wifi=1 mqtt=0` | IP laptop, broker đang chạy, tường lửa cổng 1883, tài khoản MQTT đúng mã thùng |
| Web không có dữ liệu thùng | Mã thùng trên web trùng tài khoản MQTT; log backend có dòng `bo qua ban tin` |
| `fill=null q=1` liên tục | Dây TRIG/ECHO, cầu chia áp, GND chung; vật phản xạ nằm trong 2–400 cm |
| Broker báo `Address already in use` | Dịch vụ Mosquitto của Windows đang chạy: `Stop-Service mosquitto` |
| Backend báo `JWT_SECRET` | Đặt chuỗi ngẫu nhiên ≥ 32 ký tự trong `.env` |
| Không thấy thùng mô phỏng / thùng demo trên Tổng quan | Thanh lọc đang ở nguồn **Thật** (mặc định); chọn **Mô phỏng** hoặc **Cả hai** |
| "Dịch vụ tìm địa chỉ chưa được bật" | `GEOCODER_URL` trống: nhập địa chỉ tay và đặt ghim trên bản đồ |
| "Dùng vị trí hiện tại" không chạy trên điện thoại | Trang đang là HTTP; xem mục 3.8 |
| Tìm đường báo phương tiện không khả dụng | `OSRM_FOOT_URL` / `OSRM_CART_URL` chưa đặt; chọn ô tô |
