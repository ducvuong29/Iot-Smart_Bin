# Kế hoạch triển khai và nghiệm thu

## Thứ tự thực hiện

1. **Bảo vệ thiết bị và dữ liệu.** Ghi nhận kết quả test nền. Tách cập nhật thông tin quản lý khỏi cấu hình trong `backend/src/api.ts`. Chỉ cho phép cập nhật các trường quản lý, không gọi `publishConfig`, `clearConfig` hoặc `sendCommand`. Thêm trường địa chỉ, mô tả và dữ liệu lịch sử bằng migration tương thích bản ghi cũ. Kiểm thử trên bản sao trước khi triển khai.
2. **Đợt đầu.** CAP-1 đến CAP-6 và phần tuyến ngắn nhất của CAP-7. Ưu tiên một bản đồ Hà Nội, form vị trí, hồ sơ QR, nhật ký, báo cáo CSV và lớp nhiệt. Giữ giao diện xe cơ giới khi chưa có dịch vụ đi bộ phù hợp.
3. **Đợt tiếp theo.** Hoàn thiện CAP-7, CAP-8, xuất Excel/PDF. Thử đi bộ và xe đẩy trên tuyến thực tế. So sánh tổng quãng đường và thời gian đến thùng khẩn cấp trước khi bật chế độ thông minh.

## Những chỗ dễ bỏ sót tại 8a60a06

| Vị trí | Việc cần kiểm tra |
|---|---|
| `web/components/BinMap.tsx` | Giới hạn khung nhìn, thao tác chọn điểm, lớp ghim và tuyến đang phụ thuộc HUST. Dùng cùng bản đồ cho tổng quan, form và chuyến. |
| `web/app/page.tsx`, `admin/page.tsx`, `collector/page.tsx` trong cây trang web | Bỏ lọc HUST mặc định, đồng bộ nguồn và khu vực, hỗ trợ GPS và chọn tay. |
| `backend/src/state.ts`, `api.ts`, `route.ts` | Kiểm tra danh sách ưu tiên, các ID đề nghị định tuyến, điểm đầu/cuối và phương tiện. Không âm thầm cắt điểm bằng `isOnCampus`. |
| `backend/src/collection-tasks.ts`, `sim.ts` | Rà từng điều kiện khuôn viên theo nghiệp vụ. Giữ quy tắc nhiệm vụ HUST. Không để mô phỏng điều khiển thiết bị thật. |
| `backend/src/schema.sql`, `api.ts` | Mở rộng truy vấn 7 ngày và lịch sử từng thùng thành truy vấn toàn hệ thống. Dùng cùng quy tắc lọc cho báo cáo, xuất và chi tiết. |

## Kịch bản nghiệm thu

Dùng môi trường kiểm thử có A trong HUST, B ngoài HUST thuộc Hà Nội, C mô phỏng và D chưa có tọa độ. A, B, D đại diện nguồn thật qua dữ liệu kiểm thử. Không phát lệnh thử tới thiết bị đang vận hành.

| Mã | Thao tác và kết quả bắt buộc |
|---|---|
| T01 · CAP-1/2 | Đặt B đang đầy ngoài khung HUST. Mở phiên mới thấy bản đồ ở HUST với ghim A, danh sách có A và B, cảnh báo có B, D trong nhóm thiếu vị trí, C chỉ hiện khi chọn nguồn phù hợp. Nhấn cảnh báo để tới ghim B. Quay về Bách khoa, tìm B theo mã vẫn tới đúng ghim. Chọn “Toàn Hà Nội” thấy cả A và B. Tổng số và bộ lọc không đổi. |
| T02 · CAP-3 | Lưu B qua GPS trên điện thoại, chỉnh ghim và tải lại. Lặp lại khi GPS bị từ chối và tìm địa chỉ lỗi bằng nhập tay. Không yêu cầu gõ tọa độ. Không lưu đè khi hủy. |
| T03 · CAP-3/4 | Ghi nhận các lời gọi MQTT bằng đối tượng giả lập. Sửa tên, ảnh, địa chỉ, ghim và khu vực của B. Số lần gửi cấu hình hoặc lệnh do các thao tác này bằng 0. Mẫu hợp lệ tiếp theo vẫn cập nhật đúng ID và giao diện. |
| T04 · CAP-4 | Hai mẫu chưa cho dự báo. Ba mẫu hợp lệ ở phút 0, 30, 60 với mức 20%, 25%, 30% cho tốc độ 10 điểm phần trăm/giờ. Nếu ngưỡng 90%, dự kiến còn 6 giờ tại mẫu cuối. Thu gom xong không dùng lại chuỗi cũ. |
| T05 · CAP-5 | Thử tự phát hiện và xác nhận tay theo cả hai thứ tự trong cửa sổ gộp. Chỉ có một lượt. Thiếu số đo sau thì chờ xác minh. Hai lượt độc lập ngoài cửa sổ vẫn tách riêng. |
| T06 · CAP-5/6 | Tạo một lượt A, hai lượt B, một lượt C trong kỳ. Nguồn thật có 3 lượt ở cả hai góc nhìn Bách khoa và Toàn Hà Nội. Chỉ khi chọn bộ lọc khu vực HUST mới còn 1 lượt. Nhật ký, biểu đồ và CSV khớp kể cả khi phân trang. Kiểm tra mốc nửa đêm, đổi khu vực B và kỳ không có dữ liệu. |
| T07 · CAP-7 | Lập tuyến qua A và B với đích ngoài trường. Cả hai xuất hiện đúng một lần. Chọn D hoặc điểm không tới được phải có thông báo, không tự bỏ qua. Thử 15, 16, 99 điểm và lỗi dịch vụ. |
| T08 · CAP-1/4/8 | Quét QR sau khi đổi tên vẫn mở đúng thùng. Tài khoản sinh viên không sửa vị trí hoặc tự duyệt nhiệm vụ qua giao diện hay API. Thử lại luồng nhận, nộp ảnh, duyệt nhiệm vụ HUST. |
| T09 · CAP-7/8 | Đợt sau kiểm tra tính lại tuyến giữ điểm đã hoàn thành, báo sự cố có người tiếp nhận, ảnh chỉ hiện theo quyền và trạng thái cuối được lưu. |

## Điều kiện phát hành

- Chạy lại test backend, kiểm tra kiểu dữ liệu và bản dựng web. Kiểm tra màn hình điện thoại và máy tính. Xác nhận không có thay đổi trong `firmware/` và `broker/` so với mốc bắt đầu phát triển.
- Kiểm tra thụ động thiết bị thật trước và sau phát hành trong môi trường được phép. Đối chiếu số đo mới, nhịp gửi theo cấu hình sẵn có và trạng thái kết nối. Không nạp firmware hoặc gửi cấu hình thử.
- Nếu cập nhật vị trí phát lệnh MQTT hoặc luồng nhận dữ liệu bị gián đoạn do bản mới, dừng phát hành, khôi phục web/backend trước đó và bảo toàn các bản ghi đã thu.
