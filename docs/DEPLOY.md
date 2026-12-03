# Hướng dẫn Chạy Local (Docker Compose, Web UI, API, Worker & MCP)

## 1. Yêu cầu môi trường

- **Node.js** `>= 22` và **pnpm** `11.x`
- **Docker** & **Docker Compose** (để chạy PostgreSQL + `pgvector`, MongoDB, Redis và tùy chọn Langfuse)

## 2. Khởi chạy hạ tầng Local bằng Docker Compose

```bash
# 1. Tạo file .env từ mẫu (điền GEMINI_API_KEY để dùng Gemini thật, hoặc đặt LLM_PROVIDER=mock để chạy offline)
cp .env.example .env

# 2. Khởi chạy PostgreSQL (pgvector) + MongoDB + Redis
pnpm infra:up

# (Tùy chọn) Chạy kèm Langfuse Observability UI tại http://localhost:3005
pnpm infra:up:full
```

## 3. Cài dependencies, Migrate & Seed dữ liệu mẫu

```bash
pnpm install
pnpm db:migrate
pnpm db:seed
```

Lệnh `pnpm db:seed` khởi tạo sẵn:
- **5 môn học** cùng bộ tài liệu mẫu (`data/sample-docs/`)
- **200 sinh viên**, dữ liệu điểm danh/bài tập và các tài khoản mẫu (mật khẩu mặc định `EduMind@2026`):
  - Giảng viên: `lecturer.ai@cmc.edu.vn`
  - Sinh viên: `sv001@cmc.edu.vn`
  - Quản trị viên: `admin@cmc.edu.vn`

## 4. Khởi chạy các dịch vụ Local

Mở 3 terminal riêng biệt (hoặc chạy song song):

```bash
# Terminal 1 — NestJS API Server (http://localhost:3001/api/v1)
pnpm dev:api

# Terminal 2 — BullMQ Async Worker (parse PDF/DOCX/PPTX & quét cảnh báo sớm 02:00 mỗi ngày)
pnpm dev:worker

# Terminal 3 — Next.js Web UI (http://localhost:3000)
pnpm dev:web
```

### Địa chỉ truy cập Local
- **Web Application:** `http://localhost:3000`
- **REST API Base:** `http://localhost:3001/api/v1`
- **Swagger OpenAPI Docs:** `http://localhost:3001/docs`
- **Langfuse LLMOps (khi bật `infra:up:full`):** `http://localhost:3005`

## 5. Kết nối MCP Server (`apps/mcp`) Local

```bash
# Build MCP server
pnpm --filter @edumind/mcp build

# Lấy JWT access token từ POST http://localhost:3001/api/v1/auth/login rồi kiểm thử với MCP Inspector:
EDUMIND_API_URL=http://localhost:3001/api/v1 \
EDUMIND_USER_TOKEN="<JWT_ACCESS_TOKEN>" \
npx @modelcontextprotocol/inspector node apps/mcp/dist/index.js
```

Tham khảo thêm cấu hình mẫu cho Claude Desktop tại [`apps/mcp/claude_desktop_config.example.json`](../apps/mcp/claude_desktop_config.example.json).

## 6. Kiểm thử & Đánh giá Local

```bash
pnpm typecheck      # Kiểm tra TypeScript toàn monorepo
pnpm lint           # Kiểm tra ESLint
pnpm test           # Unit tests (shared, api, worker, mcp)
pnpm test:e2e       # Supertest E2E tests cho API
pnpm eval:redteam   # Đánh giá bảo mật OWASP LLM Red-Team
pnpm eval:rag       # Đánh giá Hybrid RAG Retrieval & Refusal
pnpm build          # Build production toàn bộ 6 workspace
```

## 7. Dừng hạ tầng Docker Local

```bash
pnpm infra:down
```
