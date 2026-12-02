const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: 'STUDENT' | 'LECTURER' | 'ADMIN';
  studentCode?: string | null;
}

export interface CourseItem {
  id: string;
  code: string;
  title: string;
  description: string;
  semester: string;
}

export interface DocumentItem {
  id: string;
  originalName: string;
  status: string;
  pageCount: number | null;
  chunkCount: number;
  errorMessage: string | null;
  createdAt: string;
}

export interface CitationItem {
  documentId: string;
  fileName: string;
  pageNumber: number | null;
  chunkIndex: number;
  excerpt: string;
  score: number;
}

export interface RiskAlertItem {
  id: string;
  studentId: string;
  studentName: string;
  studentCode: string | null;
  riskScore: number;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  status: 'OPEN' | 'ACKNOWLEDGED' | 'DISMISSED' | 'RESOLVED';
  factors: Array<{ code: string; label: string; contribution: number }>;
  aiExplanation: {
    summary: string;
    keyDrivers: string[];
    suggestedActions: string[];
    urgency: string;
  } | null;
  reviewNote: string | null;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = Array.isArray(data.message) ? data.message.join(', ') : data.message;
    throw new Error(msg || `HTTP ${res.status}`);
  }
  return data as T;
}

export async function streamRagChat(params: {
  courseId: string;
  question: string;
  sessionId?: string;
  token: string;
  onToken: (delta: string) => void;
  onCitations: (payload: {
    citations: CitationItem[];
    safeAnswer?: string;
    guardrailFlags?: string[];
  }) => void;
  onMeta?: (meta: { sessionId: string; promptVersion: number }) => void;
}) {
  const res = await fetch(`${API_BASE}/courses/${params.courseId}/rag/chat/stream`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ question: params.question, sessionId: params.sessionId }),
  });

  if (!res.ok || !res.body) {
    throw new Error(`Streaming failed (HTTP ${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';

    for (const block of blocks) {
      const lines = block.split('\n');
      let eventType = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) eventType = line.slice(6).trim();
        if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      const parsed = JSON.parse(dataStr);
      if (eventType === 'meta') params.onMeta?.(parsed);
      if (eventType === 'token' && parsed.delta) params.onToken(parsed.delta);
      if (eventType === 'citations') params.onCitations(parsed);
    }
  }
}

export { API_BASE };
