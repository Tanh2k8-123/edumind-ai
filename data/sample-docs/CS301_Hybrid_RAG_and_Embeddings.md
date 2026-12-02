# CS301 — Applied AI & Hybrid RAG Engineering

## 1. Kiến trúc Hybrid RAG trong Hệ thống Học tập
Retrieval-Augmented Generation (RAG) giúp mô hình ngôn ngữ lớn (LLM) trả lời câu hỏi dựa trên kho tài liệu học thuật thực tế của trường đại học, giảm thiểu hiện tượng ảo giác (hallucination) và cung cấp trích dẫn nguồn minh bạch theo định dạng `[doc:<documentId>, p.<pageNumber>]`.

## 2. Chiến lược Chunking (Heading-Aware + Overlap)
Hệ thống tách tài liệu PDF, DOCX, PPTX và Markdown theo tiêu đề mục (heading-aware) để giữ nguyên ngữ cảnh học thuật và số trang/slide. Kích thước chunk mục tiêu là 450 token với độ chồng lấp (overlap) 75 token nhằm tránh cắt đứt câu điều kiện ở ranh giới giữa hai đoạn.

## 3. Hybrid Search & Reciprocal Rank Fusion (RRF)
Thay vì chỉ dùng Vector Search (dễ trượt với mã môn học như CS301 hoặc ký hiệu chuyên ngành), Hybrid Search chạy song song hai luồng truy hồi đã lọc trước theo `course_id`:
- Dense Vector Search bằng `pgvector` HNSW với toán tử cosine distance `<=>` (top 20).
- Lexical Full-Text Search bằng PostgreSQL `ts_rank_cd` kết hợp `immutable_unaccent` bỏ dấu tiếng Việt (top 20).
Hai danh sách xếp hạng được gộp bằng công thức Reciprocal Rank Fusion (RRF): `score(d) = sum(1 / (k + rank(d)))` với hằng số `k = 60`, chọn top 5 đoạn tốt nhất.

## 4. Ngưỡng từ chối (Refusal Threshold)
Nếu đoạn đứng đầu có độ tương đồng vector dưới 0.35 và không có điểm khớp từ khóa FTS đáng kể, hệ thống từ chối trả lời ngay mà không gọi LLM. Cơ chế này vừa chống bịa đặt câu trả lời ngoài phạm vi môn học, vừa tiết kiệm chi phí API.
