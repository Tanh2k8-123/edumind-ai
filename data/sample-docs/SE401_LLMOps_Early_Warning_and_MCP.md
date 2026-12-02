# SE401 — LLMOps, Cảnh báo sớm Sinh viên & MCP Server

## 1. Quản lý Prompt theo phiên bản và Observability
Mọi prompt được lưu trong bảng `prompt_versions` (bất biến theo cặp `key + version`) hỗ trợ kích hoạt và rollback ngay lập tức không cần redeploy. Tất cả lời gọi LLM đi qua `LlmGatewayService` để ghi nhận `inputTokens`, `outputTokens`, `latencyMs`, `estimatedCostUsd`, `promptVersion` vào MongoDB và gửi trace tới Langfuse.

## 2. Cảnh báo sớm Sinh viên (Deterministic Rule Engine + Structured LLM)
Điểm rủi ro (0–100) được tính bằng hàm thuần minh bạch gồm 4 trọng số:
- Tỷ lệ chuyên cần dưới 80%: tối đa 35 điểm.
- Điểm giữa kỳ dưới 5.0/10: tối đa 35 điểm.
- Số bài tập nộp trễ hoặc thiếu từ 2 trở lên: tối đa 20 điểm.
- Điểm trung bình bài tập giảm từ 1.5 điểm trở lên: tối đa 10 điểm.
Chỉ các sinh viên đạt mức `MEDIUM` (>= 25) hoặc `HIGH` (>= 55) mới gọi LLM sinh giải thích và kế hoạch can thiệp dạng Structured JSON kiểm chứng bằng Zod (tự sửa lỗi tối đa 2 lần nếu sai schema). Giảng viên thực hiện duyệt cuối cùng (`ACKNOWLEDGE`, `DISMISS`, `RESOLVED`).

## 3. MCP Server theo phân quyền người dùng (Chống Confused Deputy)
Model Context Protocol (MCP) Server trong `apps/mcp` là lớp mỏng không kết nối trực tiếp cơ sở dữ liệu. Mọi tool (`list_my_courses`, `search_course_docs`, `get_student_risk`, `list_assignments`, `get_course_overview`) đều gửi HTTP request tới REST API kèm JWT cá nhân của người dùng để backend thực thi RBAC thống nhất.
