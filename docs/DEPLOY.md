# Hướng dẫn Triển khai (Local Docker & Free-Tier Production)

## 1. Chạy toàn bộ hạ tầng Local bằng 1 lệnh

```bash
# 1. Tạo file .env từ mẫu (điền GEMINI_API_KEY để dùng Gemini thật, hoặc đặt LLM_PROVIDER=mock)
cp .env.example .env

# 2. Khởi chạy Postgres (pgvector) + MongoDB + Redis
pnpm infra:up
# Hoặc chạy kèm Langfuse UI (http://localhost:3005):
pnpm infra:up:full

# 3. Cài dependencies, chạy migration & seed 200 SV + 5 môn học
pnpm install
pnpm db:migrate
pnpm db:seed

# 4. Chạy API (3001), Worker nền, và Web UI (3000) ở 3 terminal
pnpm dev:api
pnpm dev:worker
pnpm dev:web
```

- **Web Demo UI:** `http://localhost:3000`
- **Swagger OpenAPI:** `http://localhost:3001/docs`
- **Langfuse LLMOps:** `http://localhost:3005` (khi bật profile `observability`)

## 2. Kết nối MCP Server (`apps/mcp`) với MCP Inspector hoặc Claude Desktop

```bash
# Lấy JWT token của sinh viên hoặc giảng viên từ POST /api/v1/auth/login
pnpm --filter @edumind/mcp build

# Kiểm thử trực tiếp bằng MCP Inspector
EDUMIND_API_URL=http://localhost:3001/api/v1 \
EDUMIND_USER_TOKEN="<JWT_ACCESS_TOKEN>" \
npx @modelcontextprotocol/inspector node apps/mcp/dist/index.js
```

## 3. Deploy Frontend (`apps/web`) lên Vercel (Monorepo)

Trong Vercel Project Settings (`Settings → Build and Deployment`):
1. **Root Directory:** đặt thành `apps/web` (bắt buộc cho pnpm monorepo để Vercel tự nhận Next.js và dùng [`apps/web/vercel.json`](../apps/web/vercel.json)).
2. **Framework Preset:** `Next.js` (tự động nhận).
3. **Environment Variables:**
   - Khi chưa deploy Backend: có thể bỏ trống — giao diện đã tích hợp **Interactive Demo Mode** để trải nghiệm ngay RAG streaming + Citation + chặn Prompt Injection + Cảnh báo sớm.
   - Khi đã deploy Backend (`apps/api`): thêm biến `NEXT_PUBLIC_API_URL=https://<api-domain>/api/v1`, đồng thời thêm domain Vercel (`https://<your-app>.vercel.app`) vào biến `CORS_ORIGINS` ở phía Backend.

## 4. Triển khai Backend Free-Tier (Cloud Run / VPS)

- **Database Free-Tier:**
  - PostgreSQL + `pgvector`: **Neon** hoặc **Supabase** (free tier hỗ trợ sẵn `vector` + `unaccent`).
  - MongoDB: **MongoDB Atlas M0** (miễn phí).
  - Redis: **Upstash Redis** (free tier).
  - Langfuse: **Langfuse Cloud Hobby** (miễn phí 50k observations/tháng).
- **Compute:**
  - `apps/api`: build `docker/Dockerfile.api` → deploy lên **Google Cloud Run** (`--port 3001`, `--min-instances 0`).
  - `apps/web`: deploy lên **Vercel** với `NEXT_PUBLIC_API_URL=https://<api-url>/api/v1`.
  - `apps/worker`: chạy trên 1 VPS nhỏ (Oracle Free Tier / Railway / Render Worker) dùng chung `DATABASE_URL` và `REDIS_URL`.
