# CS204 — Quản trị CSDL Polyglot: PostgreSQL, pgvector, MongoDB & Redis

## 1. Kiến trúc Polyglot Persistence
Mỗi hệ quản trị CSDL đảm nhiệm đúng loại workload phù hợp nhất:
- PostgreSQL 16 + `pgvector`: lưu dữ liệu quan hệ chuẩn ACID (`users`, `courses`, `enrollments`, `assignments`, `submissions`, `risk_alerts`, `prompt_versions`) và vector `document_chunks` để lọc RBAC `WHERE course_id = $1` trong cùng một câu SQL.
- MongoDB 7: lưu lịch sử hội thoại (`chat_messages`) và log chi tiết từng lời gọi AI (`ai_call_logs`) có tốc độ ghi cao và schema linh hoạt.
- Redis 7: hàng đợi BullMQ, cache embedding/response, và bộ đếm rate limit.

## 2. Chỉ mục HNSW so với IVFFlat trong pgvector
Chỉ mục HNSW (Hierarchical Navigable Small World) xây dựng đồ thị nhiều tầng cho tìm kiếm lân cận gần đúng (ANN) với độ phủ (recall) cao hơn 95% và không cần bước huấn luyện lại khi dữ liệu tài liệu được thêm mới liên tục, phù hợp hơn IVFFlat trong môi trường đại học.

## 3. Full-Text Search tiếng Việt với `immutable_unaccent` và GIN
PostgreSQL yêu cầu biểu thức của cột `GENERATED ALWAYS AS (...) STORED` phải có tính chất `IMMUTABLE`. Bọc hàm `public.unaccent('public.unaccent', $1)` trong hàm `immutable_unaccent(text)` giúp tự động chuẩn hóa văn bản tiếng Việt không dấu vào cột `content_tsv` và đánh chỉ mục GIN tốc độ cao.
