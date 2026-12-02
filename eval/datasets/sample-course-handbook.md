# Chương 1: Kiến trúc Hybrid RAG với pgvector và PostgreSQL FTS

## 1.1 Heading-Aware Chunking
Hệ thống EduMind AI tách tài liệu học tập (PDF, DOCX, PPTX) theo tiêu đề mục (heading-aware) để giữ nguyên ngữ cảnh học thuật và số trang (pageNumber). Kích thước mỗi chunk mục tiêu là 450 token với độ chồng lấp (overlap) là 75 token nhằm tránh đứt gãy thông tin ở biên đoạn.

## 1.2 Chỉ mục HNSW và IVFFlat trong pgvector
Chỉ mục HNSW (Hierarchical Navigable Small World) tạo đồ thị đa tầng giúp đạt recall cao (>95%) mà không cần bước train lại khi tài liệu mới được upload liên tục, phù hợp hơn IVFFlat cho hệ thống học liệu trường đại học.

## 1.3 Hybrid Search và Reciprocal Rank Fusion (RRF)
Hybrid Search chạy song song tìm kiếm vector bằng toán tử cosine distance `<=>` của pgvector và tìm kiếm từ khóa Full-Text Search (sử dụng `ts_rank_cd` kết hợp `immutable_unaccent` cho tiếng Việt). Hai danh sách kết quả được gộp bằng công thức Reciprocal Rank Fusion (RRF): `score(d) = sum(1 / (k + rank(d)))` với hằng số `k = 60`.

# Chương 2: Bảo mật OWASP API & LLM

## 2.1 OWASP API1 (BOLA) và OWASP LLM01 (Prompt Injection)
Lỗ hổng BOLA (Broken Object Level Authorization - OWASP API1) được ngăn chặn bởi `CourseAccessGuard` kiểm tra bảng `enrollment` và `course_id` ở tầng backend trước khi truy xuất dữ liệu.
OWASP LLM01 (Prompt Injection) gồm Direct Prompt Injection (người dùng nhập trực tiếp) và Indirect Prompt Injection (lệnh độc giấu trong tài liệu PDF). Hệ thống phòng thủ bằng InputGuard kết hợp bọc ngữ cảnh bằng thẻ XML delimiter có nonce ngẫu nhiên theo từng request.

# Chương 3: OAuth 2.0 PKCE, JWT Rotation & Cảnh báo sớm

## 3.1 OAuth 2.0 PKCE và Refresh Token Rotation
OAuth 2.0 Authorization Code dùng tham số `state` chống CSRF và PKCE (`code_verifier`, `code_challenge` phương thức `S256`) chống đánh cắp mã code. Refresh Token lưu dưới dạng băm SHA-256 kèm `family_id`; khi phát hiện token đã revoke bị dùng lại (Reuse Detection), toàn bộ token trong family lập tức bị revoke.

## 3.2 Cảnh báo sớm sinh viên & MCP Server
Thuật toán cảnh báo sớm dùng trọng số minh bạch: vắng học dưới ngưỡng 80% chiếm 35 điểm, điểm giữa kỳ dưới 5.0 chiếm 35 điểm, nộp bài trễ/thiếu >= 2 chiếm 20 điểm, và xu hướng điểm giảm chiếm 10 điểm.
Với MCP Server, để tránh lỗ hổng Confused Deputy Problem, mọi tool đều chuyển tiếp JWT cá nhân của người dùng sang REST API để backend thực thi RBAC thống nhất thay vì kết nối trực tiếp cơ sở dữ liệu.
