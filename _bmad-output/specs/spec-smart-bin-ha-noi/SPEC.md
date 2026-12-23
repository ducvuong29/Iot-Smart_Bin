---
id: SPEC-smart-bin-ha-noi
companions: [workflows.md, acceptance.md]
sources: []
---

# Smart Bin | Quản lý thu gom rác tại Hà Nội

**Phạm vi quản lý là toàn Hà Nội. HUST chỉ là góc nhìn mặc định khi mở bản đồ.** Thùng ngoài trường vẫn xuất hiện trong danh sách, cảnh báo và báo cáo ngay từ đầu.

Đặc tả cho lần phát triển tiếp theo trên nền `SmartWaste@8a60a06`. Đọc cùng [Luồng sử dụng và dữ liệu](workflows.md) và [Kế hoạch triển khai, nghiệm thu](acceptance.md).

## Why

Nhân viên cần tìm đúng thùng và lập tuyến qua nhiều khu vực Hà Nội. Quản trị viên cần đặt thùng trên bản đồ mà không phải biết tọa độ, sau đó kiểm tra được từng lượt thu gom và hiệu quả vận hành. Hệ thống hiện giới hạn nhiều thao tác trong HUST dù thiết bị thật có thể đặt ngoài trường.

## Capabilities

- **CAP-1 · Tổng quan theo vai trò**
  - **intent:** Người dùng biết ngay thùng nào cần xử lý trong phạm vi quản lý, kể cả ngoài khung bản đồ.
  - **success:** Chọn thẻ “Cần thu gom” hiển thị đúng các thùng tương ứng trên danh sách và bản đồ. Số đo mới cập nhật trạng thái mà không cần tải lại.
- **CAP-2 · Bản đồ Hà Nội**
  - **intent:** Người dùng chuyển nhanh giữa Bách khoa, toàn Hà Nội và khu vực tự tạo.
  - **success:** Bản đồ mở tại HUST. Chọn “Toàn Hà Nội” để xem rộng hơn hoặc “Bách khoa” để quay về trường. Cả hai thao tác giữ nguyên bộ lọc và số liệu. Tìm theo mã, tên, địa chỉ hoặc tòa nhà đưa đến đúng ghim.
- **CAP-3 · Địa chỉ và vị trí**
  - **intent:** Quản trị viên có thể đứng cạnh thùng để định vị hoặc nhập địa chỉ từ xa.
  - **success:** Cả hai luồng lưu được địa chỉ và ghim đã xác nhận. Khi từ chối GPS hoặc mất dịch vụ tìm địa chỉ, vẫn nhập tay và chọn được điểm trên bản đồ.
- **CAP-4 · Hồ sơ và QR**
  - **intent:** Người dùng nhận diện đúng thùng và xem tình trạng, lịch sử đo, cảnh báo, dự báo.
  - **success:** Quét QR mở đúng hồ sơ theo quyền kể cả sau khi đổi tên. Thiếu dữ liệu thì nêu lý do chưa dự báo.
- **CAP-5 · Nhật ký thu gom**
  - **intent:** Người quản lý tra cứu từng lần thu gom và đối chiếu bằng chứng.
  - **success:** Một lượt được cảm biến và nhân viên cùng ghi nhận chỉ tính một lần. Lọc, xem chi tiết và xuất dữ liệu trả cùng tập sự kiện.
- **CAP-6 · Thống kê và bản đồ nhiệt**
  - **intent:** Quản trị viên so sánh hoạt động theo thời gian và khu vực để điều chỉnh lịch thu gom.
  - **success:** Từ cột số lượt của một ngày có thể mở đúng các sự kiện tạo thành số đó. Thùng mô phỏng không làm thay đổi báo cáo thật.
- **CAP-7 · Điều phối**
  - **intent:** Nhân viên đi qua các thùng được chọn và kết thúc tại điểm tập kết.
  - **success:** Tuyến liên khu vực giữ đủ điểm hợp lệ, hiển thị thứ tự, quãng đường, thời gian di chuyển và phương tiện. Điểm không thể đến được phải có lý do.
- **CAP-8 · Phản ánh và nhiệm vụ**
  - **intent:** Sinh viên báo sự cố tại thùng, nhân viên xử lý và quản trị viên theo dõi kết quả.
  - **success:** Phản ánh gắn đúng thùng, có trạng thái và người phụ trách khi tiếp nhận. Luồng nhiệm vụ, nộp ảnh và duyệt điểm hiện có vẫn hoạt động.

## Constraints

- Dùng một bản đồ Hà Nội, chỉ đặt tâm và mức thu phóng ban đầu tại HUST. Không khóa thao tác trong trường hoặc dùng khung nhìn để giới hạn tìm kiếm, quản lý thùng, điều phối, lịch sử hay thống kê. Đợt đầu không dựng bản đồ riêng cho trường hay yêu cầu đa giác địa giới hành chính.
- Chỉ mở rộng web, backend và cơ sở dữ liệu. Giữ nguyên firmware ESP32, phần cứng, broker, topic, payload, tần suất đo/gửi, hiệu chuẩn và luồng nhận dữ liệu. Không yêu cầu nạp lại thiết bị.
- Cập nhật thông tin quản lý không gửi lệnh hay cấu hình MQTT. Cấu hình thiết bị hiện hành vẫn là thao tác riêng có phân quyền.
- Giữ dữ liệu và ID hiện hữu. Mọi thống kê phân biệt dữ liệu thật, mô phỏng và dữ liệu thiếu. Giao diện tiếng Việt, dùng được trên điện thoại và máy tính.

## Non-goals

- Không gắn GPS cho thùng, theo dõi liên tục vị trí nhân viên, suy ra khối lượng kg từ khoảng cách hoặc tự xây đồ thị đường toàn thành phố.
- Chưa triển khai ứng dụng native, mô hình học máy, PWA hay chế độ trình diễn nâng cao trong đợt đầu.

## Success signal

Một quản trị viên lưu được thùng ngoài trường bằng địa chỉ nhập tay, kiểm tra lại bằng điện thoại rồi lập tuyến chung với một thùng HUST. Nhân viên xác nhận thu gom, quản trị viên đối chiếu đúng một lượt trong lịch sử và báo cáo Hà Nội. ESP32 tiếp tục gửi số đo mà không nhận cấu hình mới do thao tác vị trí.

## Assumptions

- Mở phiên mới với bộ lọc Hà Nội và nguồn thật. Giữ lựa chọn khi chuyển màn hình trong phiên. Liên kết QR mở thẳng đúng thùng được phép xem.
- Duy trì phạm vi HUST cho nhiệm vụ sinh viên và điểm đổ rác của nhiệm vụ đến khi có quyết định mở rộng riêng.
- Lưu địa chỉ và khu vực tại thời điểm thu gom cho sự kiện mới. Dữ liệu cũ thiếu thông tin được ghi chú rõ.

## Open Questions

- Dịch vụ nào đáp ứng nhu cầu tìm địa chỉ tiếng Việt và định tuyến đi bộ, xe đẩy với chi phí vận hành chấp nhận được? Cần thử trên địa điểm thực tế trước khi bật.
