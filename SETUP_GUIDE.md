# Hướng dẫn thiết lập 5 phút — MPTeaching

Toàn bộ giao diện website bằng **tiếng Anh**, phong cách học thuật sáng sủa kiểu IELTS Computer-Based Test. Để chạy thật trên máy hoặc đưa lên **Vercel** (miễn phí), bạn chỉ cần làm theo 4 bước ngắn sau:

---

## Bước 1: Tạo Database miễn phí trên Supabase (2 phút)
1. Truy cập https://supabase.com và đăng nhập (bằng GitHub/Google).
2. Nhấn **New project** -> đặt tên (VD: `mpteaching`), chọn khu vực **Singapore** cho nhanh ở Việt Nam -> **Create new project**.
3. Chờ ~1 phút, vào menu trái **SQL Editor** -> **New query**.
4. Mở file `supabase/schema.sql` trong dự án này, **copy toàn bộ** dán vào ô SQL -> nhấn **Run** (sẽ hiện `Success. No rows returned`).
   > File SQL đã tự tạo luôn các bảng dữ liệu (`users`, `classes`, `class_members`, `assignments`, `assignment_targets`, `submissions`, `teaching_sessions`, `vocabulary_items`), bật sẵn Row Level Security (RLS) chống truy cập trực tiếp qua anon key, và tạo kho lưu file nghe (`audio` bucket, tối đa 50MB/file).
5. Vào **Project Settings** -> **API**, lưu lại 2 thông số:
   - **Project URL** -> dùng cho `NEXT_PUBLIC_SUPABASE_URL`
   - **service_role (secret)** -> dùng cho `SUPABASE_SERVICE_ROLE_KEY`

> **Lưu ý bảo mật:** Không bao giờ đưa `SUPABASE_SERVICE_ROLE_KEY` lên GitHub hoặc gửi cho học sinh. Website chỉ sử dụng key này ở phía máy chủ (Server API routes).

---

## Bước 2: Lấy Gemini API Key miễn phí (1 phút)
1. Truy cập https://aistudio.google.com/apikey
2. Nhấn **Create API key** -> copy mã key (`AIza...`) -> dùng cho `GEMINI_API_KEY`.
3. Key này giúp web tự động đọc và bóc tách file Word (`.docx`) / PDF (kèm file đáp án riêng nếu có) thành đề bài tương tác.

---

## Bước 3: Tạo file cấu hình `.env.local` và chạy thử trên máy (1 phút)
1. Copy file `.env.example` thành `.env.local` trong thư mục gốc của dự án.
2. Điền các giá trị thật vào:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://xxxxx.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOi...
   GEMINI_API_KEY=AIza...
   APP_JWT_SECRET=<chuỗi ngẫu nhiên dài ít nhất 32 ký tự>
   ```
   Tạo nhanh chuỗi `APP_JWT_SECRET` bằng Terminal:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
3. Khởi động website:
   ```bash
   npm run dev
   ```
4. Mở trình duyệt vào `http://localhost:3000`:
   - Lần đầu tiên hệ thống sẽ tự hiện màn hình **Initial Tutor Setup** để bạn tạo tài khoản Giáo viên (Admin) bằng **Username + Password**.
   - Sau khi đăng nhập, bạn có thể vào **Students & Classes** để cấp tài khoản cho học sinh (không cần email xác thực) và **New Assignment** để tải đề Word/PDF lên!

---

## Bước 4: Đưa lên mạng bằng Vercel (1 phút)
1. Đẩy thư mục dự án này lên một kho **GitHub** (để chế độ *Private*).
2. Truy cập https://vercel.com -> **Add New Project** -> chọn repo vừa đẩy.
3. Ở mục **Environment Variables**, thêm đúng 4 biến giống `.env.local`:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `GEMINI_API_KEY`
   - `APP_JWT_SECRET`
4. Nhấn **Deploy** -> bạn sẽ nhận được đường link dạng `https://mpteaching.vercel.app` để gửi cho học sinh đăng nhập và làm bài mọi lúc mọi nơi!

---

## Mẹo sử dụng nhanh
- **Upload file nghe (MP3/M4A):** File được tải trực tiếp từ trình duyệt lên Supabase Storage nên không bị giới hạn 4.5MB của Vercel.
- **Ẩn/hiện kết quả:** Công tắc **Show Results** ở mỗi bài tập hoạt động tức thì cả sau khi học sinh đã nộp. Khi tắt, hệ thống **không gửi điểm số hay đáp án** về trình duyệt học sinh (chống soi DevTools).
- **Chế độ kiểm tra (Exam Mode):** Áp dụng được cho cả đề tổng hợp lẫn bài kiểm tra chỉ có **Paragraph Writing** — tự bật Fullscreen, đếm ngược, chặn copy/paste/chuột phải, ghi log vi phạm và tự nộp bài nếu vượt quá số lần rời tab cho phép.
