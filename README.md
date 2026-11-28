# Lớp học vui – web giao bài tập tiếng Anh (Netlify)

Học sinh vào link là làm bài ngay, **không cần đăng nhập**. Chỉ giáo viên đăng nhập tại `/admin` bằng mật khẩu.

## Có gì trong bộ này
- **8 dạng bài**: trắc nghiệm, nối nghĩa, phát âm, điền từ, đục lỗ, đọc hiểu, sắp xếp câu, viết lại câu (có từ gợi ý)
- Giải thích chi tiết sau **từng câu** (song ngữ), chèn **hình ảnh** vào từng câu
- Công cụ **tô sáng / gạch chân / xóa nét** cho học sinh
- **Ghi chú trước bài**: chữ, ảnh, link hoặc nhúng Google Drive
- Nộp bài → **điểm + từng câu sai** gửi về trang quản trị (xem, lọc, xuất CSV, thống kê câu sai nhiều nhất)
- Sau khi nộp: **làm lại các câu sai** (từng lượt), kết quả mỗi lượt cũng được ghi lại
- **Nhập câu hỏi** từ file Word (.docx), ảnh (OCR) hoặc dán văn bản
- **Giao diện tuỳ chỉnh**: 5 concept màu, đổi từng màu, linh vật, họa tiết, phông, tên lớp, thông báo, CSS riêng
- **Song ngữ** Việt / Anh / Việt·Anh, **tách lớp theo trình độ** (sửa danh sách lớp trong tab Giao diện)

## Triển khai lên Netlify (khuyên dùng: qua GitHub)
Vì web có phần lưu điểm (Netlify Functions + Blobs) nên cần Netlify **build** dự án, không dùng kéo-thả thư mục được.

1. Tạo tài khoản GitHub (miễn phí), tạo repository mới (Private cũng được).
2. Bấm **Add file → Upload files**, kéo **toàn bộ nội dung thư mục này** (gồm `public`, `netlify`, `netlify.toml`, `package.json`) lên → Commit.
3. Vào netlify.com → **Add new site → Import an existing project → GitHub** → chọn repo. Netlify tự đọc `netlify.toml` (publish `public`, functions `netlify/functions`) → **Deploy**.
4. **Site configuration → Environment variables → Add a variable**: `ADMIN_PASSWORD` = mật khẩu bạn tự đặt (dài, khó đoán). Sau đó vào **Deploys → Trigger deploy → Deploy site** để áp dụng.
5. Đổi tên miền: **Site configuration → Change site name** → `ten-lop-cua-ban.netlify.app`.
6. Mở `https://ten-lop-cua-ban.netlify.app/admin` → đăng nhập → **Bài tập → ✨ Tạo bài mẫu** để thử.

Cách khác: cài Netlify CLI rồi chạy `netlify deploy --prod` trong thư mục này.

## Giao bài
Soạn bài → bật “Đăng cho học sinh làm” → Lưu → **Chép link** gửi học sinh. Hoặc gửi link trang chủ để các em tự chọn lớp.

## Chạy thử trên máy (tuỳ chọn)
```
npm install
npx netlify dev
```
(đặt `ADMIN_PASSWORD` bằng `netlify env:set` hoặc file `.env`).

## Lưu ý
- Bài được chấm trên máy học sinh (để có đáp án tức thì) nên phù hợp **bài tập/luyện tập**, không phải thi chính thức.
- OCR ảnh nhận chữ in tốt, chữ viết tay/ảnh mờ có thể sai: luôn kiểm tra các câu có dấu ⚠ trước khi đăng.
- Gói miễn phí của Netlify đủ cho lớp học nhỏ (Functions 125k lượt gọi/tháng; Blobs có hạn mức dung lượng). Ảnh được tự thu nhỏ khi tải lên.
