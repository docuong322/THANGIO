# Đưa Thần Gió Solo lên CH Play

## Bước 1: Lần tải lên đầu tiên (làm tay, Google bắt buộc)

Làm được bằng điện thoại: mở Chrome, bật **Trang web cho máy tính** trong menu ⋮.

1. Vào https://play.google.com/console, đăng ký tài khoản nhà phát triển (25 USD, một lần) và xác minh danh tính.
2. **Tạo ứng dụng**: tên `Thần Gió Solo`, ngôn ngữ Tiếng Việt, loại **Trò chơi**, **Miễn phí**.
3. Tải file `.aab` mới nhất ở trang Releases của repo (mục "Bản build …").
4. Vào **Kiểm thử → Kiểm thử nội bộ → Tạo bản phát hành**. Chọn **Sử dụng tính năng Ký ứng dụng của Play** nếu được hỏi, rồi tải file `.aab` lên.
5. Điền các mục trong **Bảng điều khiển → Thiết lập ứng dụng** theo `store/listing.md` (quyền riêng tư, quảng cáo, xếp hạng nội dung, đối tượng, an toàn dữ liệu).
6. Ở **Trang thông tin trên Cửa hàng chính**: dán mô tả trong `store/listing.md`, tải `icon-512.png`, `feature-graphic-1024x500.png` và 6 ảnh `screenshot-*.png`.

Tài khoản cá nhân mới: cần **kiểm thử kín với ít nhất 12 người trong 14 ngày** trước khi được phát hành chính thức.

## Bước 2: Tự động đẩy các bản sau (làm một lần)

1. Play Console → **Cài đặt → Truy cập API** (hoặc mở https://console.cloud.google.com) → tạo **Tài khoản dịch vụ** (Service account) trong Google Cloud, tạo **khóa JSON** và tải về.
2. Play Console → **Người dùng và quyền → Mời người dùng mới**: nhập email của tài khoản dịch vụ, cấp quyền cho ứng dụng Thần Gió Solo với quyền **Phát hành lên kênh thử nghiệm** (và **Quản lý bản phát hành chính thức** nếu muốn).
3. GitHub repo → **Settings → Secrets and variables → Actions → New repository secret**:
   - Name: `PLAY_SERVICE_ACCOUNT_JSON`
   - Secret: dán toàn bộ nội dung file JSON.

Từ đó, mỗi lần code được đẩy lên `main`, GitHub tự build và đưa bản mới lên kênh **Kiểm thử nội bộ** dưới dạng bản nháp. Bạn chỉ cần vào Play Console bấm **Phát hành** hoặc chuyển bản đó sang kiểm thử kín hay chính thức.
