# Thần Gió Solo

Game đối kháng 1 đấu 1 kiểu MOBA trên điện thoại. Hai kiếm khách gió đấu trên một cây cầu băng, có lính, trụ và bình máu.

- **Đấu với máy**: 3 mức Dễ, Thường, Khó.
- **Online 2 máy**: một người tạo phòng, người kia nhập mã 6 ký tự. Hai máy nối trực tiếp với nhau qua WebRTC.
- **Thắng**: hạ đối thủ 3 lần hoặc phá trụ của đối phương.

## Bộ chiêu

| Phím | Chiêu | Tác dụng |
|---|---|---|
| Nội tại | Phong Lưu | Chạy để tích thanh gió. Khi đầy, đòn đánh tiếp theo trúng bạn sẽ bị một lá chắn đỡ. |
| Q | Trảm Phong | Đâm thẳng. Trúng 2 lần thì lần thứ 3 phóng lốc xoáy hất tung. Dùng Q trong lúc lướt E sẽ chém vòng tròn. |
| W | Tường Gió | Dựng tường chặn đạn và lốc của đối phương trong 4 giây. |
| E | Lướt Gió | Lướt xuyên qua một kẻ địch. Mỗi mục tiêu phải chờ 7 giây mới lướt lại được. |
| R | Phong Ấn Kiếm | Dịch chuyển tới tướng địch đang bị hất tung và chém liên hoàn. Mở từ cấp 3. |

**Điều khiển:** trên điện thoại, cần gạt bên trái để đi; chạm nút chiêu để tự ngắm, hoặc giữ và kéo để ngắm tay. Trên máy tính, dùng phím mũi tên hoặc chuột phải để đi, Space để đánh, Q W E R để dùng chiêu theo hướng chuột.

## Cấu trúc

```
src/sim.js      luật chơi (chạy trên máy chủ phòng hoặc khi đấu máy)
src/bot.js      AI
src/render.js   đồ họa 3D (three.js), hiệu ứng, âm thanh
src/main.js     giao diện, điều khiển, chơi online (PeerJS)
android/        dự án Android (Capacitor 8, target SDK 36)
store/          ảnh và nội dung cho trang CH Play
.github/workflows/web.yml      đăng bản web lên GitHub Pages
.github/workflows/android.yml  build file AAB để nộp CH Play
```

## Chạy trên máy tính

```bash
npm install
npm run dev
```

## Đưa lên CH Play

### 1. Khóa ký app (chỉ làm một lần)

Workflow Android cần 4 secret trong **Settings → Secrets and variables → Actions** của repo:

| Secret | Giá trị |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | nội dung file `upload-key.jks` mã hóa base64 |
| `ANDROID_KEYSTORE_PASSWORD` | mật khẩu kho khóa |
| `ANDROID_KEY_ALIAS` | `upload` |
| `ANDROID_KEY_PASSWORD` | mật khẩu khóa |

Hãy giữ file `upload-key.jks` và mật khẩu ở nơi an toàn (ví dụ Google Drive riêng). Đừng bao giờ commit file này lên GitHub.

### 2. Build file AAB

Vào tab **Actions → Android (AAB cho CH Play) → Run workflow**. Khoảng 5 phút sau, mở lần chạy đó và tải phần **Artifacts** về. Bên trong có:
- `app-release.aab`: file để nộp lên CH Play.
- `app-release.apk`: file để cài thử trực tiếp trên điện thoại.

Mỗi lần build, mã phiên bản (versionCode) tự tăng, nên lần nào cũng nộp được bản mới.

### 3. Tạo app trên Google Play Console

1. Đăng ký tài khoản nhà phát triển tại play.google.com/console (phí 25 USD, trả một lần).
2. **Tạo ứng dụng**: tên `Thần Gió Solo`, loại Trò chơi, Miễn phí.
3. **Thiết lập ứng dụng**: điền theo `store/listing.md`.
   - Chính sách quyền riêng tư: `https://<tên-github>.github.io/<tên-repo>/privacy.html`
   - Quảng cáo: Không. Quyền truy cập: không cần tài khoản.
   - An toàn dữ liệu: không thu thập dữ liệu (xem `store/listing.md`).
4. **Thử nghiệm → Thử nghiệm kín**: tải file `.aab` lên. Với tài khoản cá nhân mới, Google yêu cầu thử nghiệm kín với ít nhất 12 người trong 14 ngày trước khi được phát hành chính thức.
5. Sau đó vào **Phát hành chính thức** và tải lại file `.aab` (hoặc chuyển bản thử nghiệm lên).

### 4. Bản web

Bật **Settings → Pages → Source: GitHub Actions**. Mỗi lần đẩy lên nhánh `main`, game được đăng tại `https://<tên-github>.github.io/<tên-repo>/`, và trang chính sách quyền riêng tư cũng nằm ở đó.

## Lưu ý

- Đây là tướng và bản đồ tự thiết kế, không dùng tên, hình ảnh hay tài sản của Riot Games. Đừng thêm tên "Yasuo", "League of Legends" hay "Tốc Chiến" vào app hay trang CH Play, vì app có thể bị gỡ do vi phạm thương hiệu.
- Chơi online dùng máy chủ ghép nối miễn phí của PeerJS. Một số mạng 4G chặn kết nối trực tiếp; khi đó hãy thử Wi-Fi.

## Làm lại ảnh cho CH Play

Ảnh icon và ảnh nổi bật được dựng từ chính mô hình chibi trong game:

```bash
npx vite
```

Mở `http://localhost:5173/tools/art.html?m=icon` (hoặc `m=feature`, `m=fg`, `m=bg`) rồi chụp khung hình. Sau khi thay ảnh trong `assets/`, chạy `npx capacitor-assets generate --android` để tạo lại icon Android.
