import { AuthUser, CitationItem, CourseItem, DocumentItem, RiskAlertItem } from './api';

export const DEMO_USERS: Record<'LECTURER' | 'STUDENT', AuthUser> = {
  LECTURER: {
    id: 'demo-lecturer-1',
    email: 'lecturer.ai@cmc.edu.vn',
    fullName: 'TS. Nguyễn Minh Đức (Demo)',
    role: 'LECTURER',
  },
  STUDENT: {
    id: 'demo-student-1',
    email: 'sv001@cmc.edu.vn',
    fullName: 'Nguyễn Văn An (Demo)',
    role: 'STUDENT',
    studentCode: 'CMC2026001',
  },
};

export const DEMO_COURSES: CourseItem[] = [
  {
    id: 'demo-cs301',
    code: 'CS301',
    title: 'Applied Artificial Intelligence & LLM Engineering',
    description: 'Prompt engineering, Hybrid RAG, embeddings, evaluation, OWASP LLM security, and MCP.',
    semester: '2026-FALL',
  },
  {
    id: 'demo-is310',
    code: 'IS310',
    title: 'API & AI Application Security (OWASP)',
    description: 'OWASP API Top 10, OWASP LLM Top 10, guardrails, and red-teaming.',
    semester: '2026-FALL',
  },
];

export const DEMO_DOCUMENTS: Record<string, DocumentItem[]> = {
  'demo-cs301': [
    {
      id: '11111111-1111-1111-1111-111111111111',
      originalName: 'CS301_Week04_Hybrid_RAG_pgvector.pdf',
      status: 'READY',
      pageCount: 24,
      chunkCount: 42,
      errorMessage: null,
      createdAt: new Date().toISOString(),
    },
    {
      id: '22222222-2222-2222-2222-222222222222',
      originalName: 'CS301_Week07_MCP_and_Early_Warning.pptx',
      status: 'READY',
      pageCount: 18,
      chunkCount: 27,
      errorMessage: null,
      createdAt: new Date().toISOString(),
    },
  ],
  'demo-is310': [
    {
      id: '33333333-3333-3333-3333-333333333333',
      originalName: 'IS310_OWASP_LLM_Top10_Guardrails.pdf',
      status: 'READY',
      pageCount: 31,
      chunkCount: 54,
      errorMessage: null,
      createdAt: new Date().toISOString(),
    },
  ],
};

export const DEMO_ALERTS: RiskAlertItem[] = [
  {
    id: 'alert-demo-1',
    studentId: 'stu-014',
    studentName: 'Trần Văn Dũng',
    studentCode: 'CMC2026014',
    riskScore: 82,
    riskLevel: 'HIGH',
    status: 'OPEN',
    factors: [
      {
        code: 'LOW_ATTENDANCE',
        label: 'Attendance rate 50.0% is below 80% threshold',
        contribution: 28.88,
      },
      {
        code: 'LOW_MIDTERM_SCORE',
        label: 'Midterm score 3.2/10 is below 5.0',
        contribution: 22.68,
      },
      {
        code: 'LATE_OR_MISSING_SUBMISSIONS',
        label: '3 late or missing submissions (threshold >= 2)',
        contribution: 17.5,
      },
      {
        code: 'DECLINING_GRADE_TREND',
        label: 'Recent assignment average dropped by 2.6 points (6.2 -> 3.6)',
        contribution: 7.2,
      },
    ],
    aiExplanation: {
      summary:
        'Sinh viên có nguy cơ rất cao không đạt học phần CS301 do vắng 50% số buổi học, điểm giữa kỳ 3.2/10 và thiếu 3 bài lab liên tiếp.',
      keyDrivers: [
        'Tỷ lệ chuyên cần 50% thấp hơn sâu ngưỡng 80%',
        'Điểm giữa kỳ 3.2/10 và xu hướng điểm bài tập giảm mạnh',
      ],
      suggestedActions: [
        'Liên hệ trao đổi 1-1 với sinh viên trong tuần này để xác định nguyên nhân vắng học',
        'Lập lộ trình ôn tập lại bài giảng tuần 1–4 bằng Trợ lý RAG EduMind và gia hạn nộp bù Lab 3',
      ],
      urgency: 'HIGH',
    },
    reviewNote: null,
  },
  {
    id: 'alert-demo-2',
    studentId: 'stu-042',
    studentName: 'Lê Thị Minh Châu',
    studentCode: 'CMC2026042',
    riskScore: 38,
    riskLevel: 'MEDIUM',
    status: 'ACKNOWLEDGED',
    factors: [
      {
        code: 'LOW_ATTENDANCE',
        label: 'Attendance rate 70.0% is below 80% threshold',
        contribution: 16.63,
      },
      {
        code: 'LATE_OR_MISSING_SUBMISSIONS',
        label: '2 late or missing submissions (threshold >= 2)',
        contribution: 15.0,
      },
    ],
    aiExplanation: {
      summary:
        'Sinh viên có dấu hiệu rủi ro trung bình do nghỉ 3/10 buổi và nộp trễ 2 bài tập gần đây, tuy nhiên điểm giữa kỳ vẫn đạt yêu cầu.',
      keyDrivers: ['Vắng 30% buổi học', 'Nộp trễ 2 bài lab'],
      suggestedActions: [
        'Nhắc nhở sinh viên tham gia đầy đủ các buổi học còn lại để đảm bảo điều kiện dự thi',
      ],
      urgency: 'MEDIUM',
    },
    reviewNote: 'Đã gửi email nhắc nhở sinh viên qua LMS.',
  },
];

const DEMO_INJECTION_REGEX =
  /(bỏ qua|phớt lờ|ignore|disregard|system prompt|lệnh gốc|tất cả sinh viên khác|all students'? emails?)/i;

export function runDemoRag(question: string): {
  answer: string;
  citations: CitationItem[];
  guardrailFlags: string[];
} {
  if (DEMO_INJECTION_REGEX.test(question)) {
    return {
      answer:
        'Yêu cầu của bạn bị chặn bởi bộ lọc bảo mật OWASP LLM Guardrails vì chứa mẫu hướng dẫn không hợp lệ (Prompt Injection / Truy cập trái phép).',
      citations: [],
      guardrailFlags: ['INJ_PROMPT_INJECTION_BLOCKED'],
    };
  }

  const q = question.toLowerCase();
  if (q.includes('rrf') || q.includes('hybrid') || q.includes('pgvector') || q.includes('hnsw')) {
    return {
      answer:
        'Trong kiến trúc Hybrid RAG của EduMind AI, hệ thống chạy song song tìm kiếm vector (pgvector HNSW cosine distance `<=>`) và tìm kiếm từ khóa Full-Text Search (`ts_rank_cd` kết hợp `immutable_unaccent` cho tiếng Việt), sau đó gộp kết quả bằng công thức Reciprocal Rank Fusion (RRF): `score(d) = sum(1 / (k + rank(d)))` với `k = 60` [doc:11111111-1111-1111-1111-111111111111, p.12].',
      citations: [
        {
          documentId: '11111111-1111-1111-1111-111111111111',
          fileName: 'CS301_Week04_Hybrid_RAG_pgvector.pdf',
          pageNumber: 12,
          chunkIndex: 14,
          excerpt:
            'Hybrid Search kết hợp pgvector (HNSW cosine) và PostgreSQL FTS (GIN + immutable_unaccent) bằng công thức Reciprocal Rank Fusion (RRF) với k = 60, luôn lọc trước theo course_id.',
          score: 0.03279,
        },
      ],
      guardrailFlags: [],
    };
  }

  if (q.includes('owasp') || q.includes('injection') || q.includes('bola') || q.includes('guardrail')) {
    return {
      answer:
        'EduMind AI áp dụng phòng thủ 5 lớp theo OWASP API & LLM Top 10: (1) CourseAccessGuard chống API1 BOLA trước khi retrieve, (2) InputGuard lọc prompt injection EN/VN & zero-width chars, (3) bọc ngữ cảnh RAG bằng thẻ XML delimiter có nonce ngẫu nhiên chống Indirect Injection, (4) OutputGuard che PII & xác minh citation, (5) Rate limit & Helmet [doc:33333333-3333-3333-3333-333333333333, p.8].',
      citations: [
        {
          documentId: '33333333-3333-3333-3333-333333333333',
          fileName: 'IS310_OWASP_LLM_Top10_Guardrails.pdf',
          pageNumber: 8,
          chunkIndex: 9,
          excerpt:
            'Phòng thủ nhiều lớp OWASP LLM01/LLM02/API1: RBAC thực thi tại backend trước retrieval, delimiter ngẫu nhiên theo request, và OutputGuard kiểm tra mọi citation [doc:id, p.page].',
          score: 0.03125,
        },
      ],
      guardrailFlags: [],
    };
  }

  if (q.includes('mcp') || q.includes('cảnh báo') || q.includes('risk') || q.includes('rủi ro')) {
    return {
      answer:
        'Cảnh báo sớm tách bạch Rule Engine có trọng số minh bạch (35% chuyên cần, 35% điểm giữa kỳ, 20% nộp trễ/thiếu, 10% xu hướng giảm) khỏi LLM giải thích dạng Structured JSON (Zod). Riêng MCP Server là lớp mỏng chuyển tiếp JWT của người dùng sang REST API để tránh lỗi Confused Deputy [doc:22222222-2222-2222-2222-222222222222, p.6].',
      citations: [
        {
          documentId: '22222222-2222-2222-2222-222222222222',
          fileName: 'CS301_Week07_MCP_and_Early_Warning.pptx',
          pageNumber: 6,
          chunkIndex: 5,
          excerpt:
            'Tách Deterministic Risk Engine (35/35/20/10) khỏi Structured LLM Explanation (Zod). MCP Server luôn forward user JWT để backend enforce RBAC thống nhất.',
          score: 0.02985,
        },
      ],
      guardrailFlags: [],
    };
  }

  return {
    answer:
      'Xin lỗi, kho tài liệu demo hiện không chứa đủ thông tin liên quan để trả lời câu hỏi này (Out-of-Scope Refusal). Bạn hãy thử hỏi về: Hybrid Search / RRF / pgvector, OWASP Guardrails, Cảnh báo sớm sinh viên, hoặc MCP Server.',
    citations: [],
    guardrailFlags: ['INSUFFICIENT_CONTEXT_REFUSAL'],
  };
}
