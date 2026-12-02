# SE302 — Backend Engineering với TypeScript & NestJS

## 1. Xác thực mật khẩu với Argon2id
Mật khẩu người dùng không bao giờ được lưu dạng rõ hay băm bằng SHA-256 thuần. EduMind AI sử dụng thuật toán Argon2id (memory-hard) giúp chống tấn công brute-force bằng GPU/ASIC theo khuyến nghị của OWASP.

## 2. JWT Access Token và Refresh Token Rotation + Reuse Detection
- Access Token sống ngắn hạn (15 phút), xác thực stateless qua `JwtAuthGuard`.
- Refresh Token là chuỗi ngẫu nhiên 48 bytes lưu trong PostgreSQL dưới dạng băm SHA-256 gắn với `family_id`.
- Mỗi lần gọi `/auth/refresh`, token cũ bị thu hồi (`revoked_at`) và cấp cặp token mới trong cùng `family_id`. Nếu phát hiện một token đã bị thu hồi xuất hiện lại (Reuse Detection), toàn bộ các token cùng `family_id` lập tức bị thu hồi để vô hiệu hóa phiên bị đánh cắp.

## 3. Google OAuth 2.0 Authorization Code + PKCE (S256)
Backend sinh `state` ngẫu nhiên lưu trên Redis (TTL 10 phút, dùng một lần) để chống CSRF, kết hợp PKCE (`code_verifier` và `code_challenge = BASE64URL(SHA256(code_verifier))`) để ngăn chặn tấn công đánh cắp `authorization_code` trên đường truyền.

## 4. Xử lý bất đồng bộ với BullMQ Worker
Upload tài liệu chỉ kiểm tra định dạng, magic bytes (`%PDF-`, `PK` cho DOCX/PPTX) và đưa job vào hàng đợi Redis BullMQ (tối đa 3 lần retry theo exponential backoff). Tiến trình `apps/worker` thực hiện parse, chunking và embedding độc lập để không làm nghẽn HTTP API.
