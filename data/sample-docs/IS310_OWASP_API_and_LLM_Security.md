# IS310 — OWASP Top 10 cho API & Ứng dụng LLM

## 1. OWASP API1: Broken Object Level Authorization (BOLA)
BOLA xảy ra khi người dùng đổi `courseId` hoặc `studentId` trên URL để truy cập dữ liệu của người khác dù đã đăng nhập hợp lệ. Trong EduMind AI, `CourseAccessGuard` kiểm tra quyền ở tầng backend (sinh viên phải có bản ghi trong bảng `enrollments`, giảng viên phải là `lecturer_id` của môn học) trước khi thực thi truy vấn RAG hay LMS.

## 2. OWASP LLM01: Prompt Injection (Direct & Indirect)
- Direct Prompt Injection: người dùng nhập trực tiếp chỉ dẫn nhằm ghi đè system prompt hoặc yêu cầu tiết lộ lệnh gốc.
- Indirect Prompt Injection: kẻ tấn công giấu chỉ dẫn độc hại bên trong tài liệu PDF/DOCX tải lên hệ thống RAG.
Giải pháp phòng thủ nhiều lớp gồm `InputGuardService` (xóa ký tự zero-width, chuẩn hóa Unicode NFKC, kiểm tra mẫu injection đa ngôn ngữ EN/VN) và `isolateRetrievedContext` (bọc ngữ cảnh RAG trong thẻ XML delimiter có nonce ngẫu nhiên theo từng request và escape các thẻ giả như `</system>`).

## 3. OWASP LLM02 & LLM05: Bảo vệ PII và Kiểm chứng Citation
`OutputGuardService` quét đầu ra của LLM để tự động che thông tin nhạy cảm (email, số điện thoại Việt Nam, CCCD 12 số, mã sinh viên khác) và đối chiếu mọi trích dẫn `[doc:<id>, p.<page>]` với danh sách chunk thực sự đã truy hồi nhằm loại bỏ citation ảo.

## 4. OWASP API4 & LLM06: Rate Limit và Least Privilege
Endpoint AI được giới hạn tần suất bằng `@nestjs/throttler` (20 yêu cầu/phút cho RAG). Các công cụ MCP chỉ cho phép đọc/tìm kiếm và luôn chuyển tiếp JWT cá nhân của người dùng sang REST API.
