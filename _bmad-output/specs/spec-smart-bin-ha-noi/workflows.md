# Luồng sử dụng và dữ liệu

## CAP-1, CAP-2 · Một bản đồ chung

Giữ Leaflet và nền OpenStreetMap. Khi mở bản đồ quản lý lần đầu, đặt tâm và mức thu phóng tại Bách khoa. Bộ lọc khu vực mặc định là “Toàn Hà Nội”.

- **Góc nhìn.** Các nút “Bách khoa”, “Toàn Hà Nội”, “Vị trí của tôi” và thao tác kéo, thu phóng chỉ thay đổi phần bản đồ nhìn thấy. Không thay đổi bộ lọc, tổng số, danh sách ưu tiên hay điểm đã chọn cho tuyến.
- **Phạm vi dữ liệu.** Chỉ thu hẹp dữ liệu theo địa bàn khi người dùng chủ động chọn bộ lọc khu vực. Ở mặc định, tìm kiếm và cảnh báo bao phủ toàn Hà Nội. Chọn cảnh báo của thùng ngoài khung để di chuyển tới ghim và mở thông tin thùng. Khi mở một thùng cụ thể hoặc tuyến đã lập, ưu tiên hiển thị đúng vị trí hoặc toàn tuyến.

- Máy tính dùng thanh điều hướng trái, nền sáng, xanh lục đậm. Điện thoại dùng bản đồ với danh sách có thể thu gọn. Trạng thái có chữ và biểu tượng ngoài màu sắc.
- Tổng quan hiển thị tổng thùng, cần thu gom, mất kết nối, đã thu gom hôm nay, cảnh báo, danh sách ưu tiên và thời gian cập nhật lần cuối. Phân biệt số thùng với số lượt.
- Bản đồ có tìm kiếm, gom cụm khi thu nhỏ, ghim mức đầy, lọc khu vực, trạng thái, nguồn, chọn nhiều thùng và xem điểm tập kết. Chọn dòng để thấy ghim, chọn ghim để mở hồ sơ hoặc thêm vào tuyến. Thùng thiếu vị trí có danh sách riêng để bổ sung.
- Đồng bộ phạm vi, nguồn giữa tổng quan, bản đồ, điều phối, lịch sử và thống kê. Nhãn “Mô phỏng” luôn hiện khi xem dữ liệu giả lập. Nếu xem cả hai, tách riêng tổng từng nguồn.
- Quản trị viên quản lý thùng, khu vực, tài khoản, báo cáo và quyền hiện có. Nhân viên dùng danh sách, tuyến và xác nhận thu gom. Sinh viên tìm thùng gần nhất còn chỗ, xem nhiệm vụ và báo sự cố. API kiểm tra quyền cho từng hành động, kể cả khi vào bằng QR.

## CAP-3 · Thêm hoặc sửa vị trí

Form gồm mã thùng, tên, khu vực chọn hoặc tạo mới, địa chỉ, mô tả vị trí, ảnh và bản đồ xem trước. Khi sửa vị trí, giữ nguyên mã liên kết thiết bị và nguồn. Đưa tọa độ vào phần nâng cao.

1. **Dùng vị trí hiện tại** chỉ hỏi quyền khi nhấn nút trên trình duyệt hỗ trợ định vị. Triển khai HTTPS cho điện thoại. Hiện vòng sai số và địa chỉ gợi ý nếu có. Đây là vị trí điện thoại. Người dùng cần đứng cạnh thùng và xác nhận trước khi lưu.
2. **Nhập địa chỉ** cho phép gõ tự do, chọn gợi ý tại Hà Nội hoặc chọn điểm trực tiếp. Với nhiều kết quả, hiển thị địa chỉ đủ để phân biệt. Nếu dịch vụ tìm kiếm lỗi, giữ văn bản và cho đặt ghim tay.
3. Cả hai cách đều cho kéo ghim, sửa mô tả và xác nhận. Không ghi đè địa chỉ đã sửa bằng kết quả tìm kiếm trả về muộn. Khi đổi địa chỉ sau khi chọn ghim, yêu cầu kiểm tra lại vị trí.
4. Kiểm tra cặp tọa độ hợp lệ ở giao diện và API. Cảnh báo khi ghim gần trùng hoặc cách xa vùng xem Hà Nội, cho xác nhận lại. Không bắt buộc thuộc HUST. GPS bị từ chối, hết thời gian hoặc thiếu chính xác vẫn cho dùng cách thủ công.
5. Chỉ lưu vị trí thùng đã xác nhận. Không lưu lịch sử di chuyển điện thoại. Khi mở lại, hiện đúng ghim, địa chỉ và khu vực kể cả khi dịch vụ tìm địa chỉ không hoạt động.

## CAP-4, CAP-5 · Hồ sơ và nhật ký

Hồ sơ có ảnh, địa chỉ, bản đồ, QR in được, mức đầy, liên lạc gần nhất, biểu đồ đo, lần thu gom, cảnh báo và cấu hình theo quyền. QR dùng định danh ổn định, không cấp quyền xác nhận. Giữ các khoảng đo 6 giờ, 24 giờ và 7 ngày.

Giữ cách tính của backend trong `backend/src/state.ts` và `analytics.ts`. Hồi quy tuyến tính trên các mẫu hợp lệ, nắp đóng, sau lần thu gom cuối và trong 24 giờ gần nhất. Cần ít nhất 3 mẫu trải từ 10 phút. Hiện tốc độ theo điểm phần trăm/giờ, thời điểm dự kiến chạm ngưỡng đầy của thùng và thời lượng dữ liệu dùng để ước tính. Phân biệt đã đầy, chưa đủ mẫu, dữ liệu cũ và tốc độ không tăng đáng kể.

Nhật ký lấy từ `collection_events`, phân trang mới nhất trước. Lọc hôm nay, hôm qua, 7 ngày, 30 ngày hoặc tùy chọn, khu vực, thùng, người thực hiện, phương thức và nguồn. Chi tiết có giờ, địa chỉ, ghim, mức trước/sau, người xác nhận nếu có, ảnh và ghi chú nếu đã liên kết. Không gán tên nhân viên cho lần tự phát hiện khi chưa có bằng chứng.

Giữ cơ chế gộp sự kiện tự động và thủ công hiện có. Thiếu số đo sau thu gom hiển thị **Chờ xác minh**. Không lấy giá trị tạm 0% trên màn hình làm số đo thực. Với sự kiện mới, lưu khu vực, địa chỉ, vị trí và nguồn tại thời điểm ghi nhận để di chuyển thùng không đổi báo cáo cũ. Bản ghi cũ không có lịch sử vị trí phải ghi rõ thiếu dữ liệu.

## CAP-6 · Báo cáo

| Mục | Quy tắc |
|---|---|
| Lượt theo ngày, giờ, khu vực | Đếm sự kiện sau gộp. Chọn một cột mở nhật ký với cùng bộ lọc. |
| Mức đầy trước thu gom | Trung bình các lượt có số đo trước hợp lệ, hiển thị số mẫu. |
| Khoảng cách giữa các lượt | Thời gian giữa hai lần liên tiếp của cùng thùng. |
| Thời gian phản ứng | Từ lần đầu đạt ngưỡng đầy trong một chu kỳ đến lần thu gom kế tiếp. Bỏ chu kỳ thiếu mốc và báo số lượt không đủ dữ liệu. |
| Thiết bị trực tuyến | Số thùng hoạt động đang kết nối trên tổng thùng hoạt động của nguồn đã chọn tại thời điểm xem. |
| Xu hướng và bản đồ nhiệt | So sánh kỳ trước cùng độ dài, mức đầy theo giờ, top 10 thùng đầy nhanh, phân bố trạng thái. Lớp nhiệt mặc định theo số lượt có tọa độ, ghi rõ đơn vị và số lượt thiếu vị trí. |

Dùng giờ Việt Nam, từ đầu ngày bắt đầu đến trước đầu ngày sau ngày kết thúc. Phân biệt không có lượt với thiếu số đo. Xuất CSV theo toàn bộ bộ lọc, bổ sung Excel và PDF ở đợt sau. Không quy đổi sang kg.

## CAP-7 · Tìm đường và chuyến thu gom

Chọn các thùng cần gom, điểm đầu từ GPS hoặc đặt tay và đích tại điểm tập kết hoặc địa điểm chọn trên bản đồ. Tách điểm tập kết chuyến khỏi điểm đổ rác nhiệm vụ sinh viên.

- **Ngắn nhất** dùng ma trận khoảng cách theo đường đi, giữ Held–Karp với tối đa 15 điểm trung gian, tìm kiếm cục bộ cho 16–98 điểm. Chỉ gắn nhãn tối ưu chính xác theo ma trận khi có bảo đảm. Vượt giới hạn thì đề nghị chia chuyến.
- **Khẩn cấp** xếp thùng đầy lâu lên trước. **Thông minh** cân bằng quãng đường, mức đầy, thời gian tồn đọng và dự báo. Chỉ bật mặc định sau khi so sánh trên cùng tập điểm với chế độ ngắn nhất. Thiếu dự báo vẫn giữ thùng.
- Giữ tuyến xe cơ giới hiện có. Ưu tiên khảo sát đường đi bộ và xe đẩy. Chỉ bật phương tiện có dữ liệu đường phù hợp. Không đổi nhãn tuyến ô tô thành lối đi bộ. Dịch vụ lỗi thì giữ danh sách, giải thích và cho thử lại.
- Hiện thứ tự, đường vẽ, quãng đường và thời gian di chuyển từng chặng và toàn tuyến. Khi phân công chuyến, nhân viên có thể quét QR, xác nhận, bỏ qua có lý do hoặc báo sự cố. Tính lại phần còn lại từ vị trí mới, giữ các điểm đã xong. Lưu kết quả chuyến.

## CAP-8 · Cộng đồng

Giữ nghiệp vụ sinh viên HUST hiện tại. Phản ánh từ QR hoặc hồ sơ gồm loại sự cố, mô tả, ảnh tùy chọn và thùng liên quan. Trung tâm cảnh báo phân biệt phản ánh với cảnh báo cảm biến. Theo dõi Mới → Đã tiếp nhận → Đang xử lý → Hoàn thành, lưu người phụ trách và thời điểm chuyển trạng thái.
