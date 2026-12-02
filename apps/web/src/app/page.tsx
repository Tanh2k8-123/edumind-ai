'use client';

import React, { useEffect, useState } from 'react';
import {
  API_BASE,
  apiFetch,
  AuthUser,
  CitationItem,
  CourseItem,
  DocumentItem,
  RiskAlertItem,
  streamRagChat,
} from '../lib/api';
import {
  DEMO_ALERTS,
  DEMO_COURSES,
  DEMO_DOCUMENTS,
  DEMO_USERS,
  runDemoRag,
} from '../lib/demo-data';

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  citations?: CitationItem[];
  guardrailFlags?: string[];
  promptVersion?: number;
}

export default function HomePage() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [demoMode, setDemoMode] = useState(false);

  // Login form state
  const [email, setEmail] = useState('lecturer.ai@cmc.edu.vn');
  const [password, setPassword] = useState('EduMind@2026');
  const [emailInvalid, setEmailInvalid] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  // App state
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'rag' | 'docs' | 'alerts'>('rag');

  // Documents
  const [docs, setDocs] = useState<DocumentItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [docStatusMsg, setDocStatusMsg] = useState<string | null>(null);

  // RAG Chat
  const [chatLog, setChatLog] = useState<ChatTurn[]>([]);
  const [question, setQuestion] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [selectedCitation, setSelectedCitation] = useState<CitationItem | null>(null);

  // Early Warning
  const [alerts, setAlerts] = useState<RiskAlertItem[]>([]);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    if (!token || demoMode) return;
    apiFetch<CourseItem[]>('/courses', {}, token)
      .then((list) => {
        setCourses(list);
        if (list.length > 0) setSelectedCourseId(list[0].id);
      })
      .catch((err) => setAuthError((err as Error).message));
  }, [token, demoMode]);

  useEffect(() => {
    if (!token || !selectedCourseId) return;
    if (demoMode) {
      setDocs(DEMO_DOCUMENTS[selectedCourseId] ?? []);
      setAlerts(DEMO_ALERTS);
      return;
    }
    refreshCourseData(selectedCourseId, token, user?.role);
  }, [token, selectedCourseId, user?.role, demoMode]);

  function enterDemoMode(role: 'LECTURER' | 'STUDENT') {
    setDemoMode(true);
    setToken('demo-jwt-token');
    setUser(DEMO_USERS[role]);
    setCourses(DEMO_COURSES);
    setSelectedCourseId(DEMO_COURSES[0].id);
    setDocs(DEMO_DOCUMENTS[DEMO_COURSES[0].id] ?? []);
    setAlerts(DEMO_ALERTS);
    setChatLog([]);
    setAuthError(null);
  }

  async function refreshCourseData(courseId: string, jwt: string, role?: string) {
    try {
      const docList = await apiFetch<DocumentItem[]>(`/courses/${courseId}/documents`, {}, jwt);
      setDocs(docList);
    } catch {
      setDocs([]);
    }

    if (role === 'LECTURER' || role === 'ADMIN') {
      try {
        const alertList = await apiFetch<RiskAlertItem[]>(
          `/courses/${courseId}/risk-alerts`,
          {},
          jwt,
        );
        setAlerts(alertList);
      } catch {
        setAlerts([]);
      }
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await apiFetch<{ accessToken: string; user: AuthUser }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setToken(res.accessToken);
      setUser(res.user);
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleGoogleOAuth() {
    try {
      const res = await apiFetch<{ authorizationUrl: string }>('/auth/google');
      window.location.href = res.authorizationUrl;
    } catch (err) {
      setAuthError(`Google OAuth chưa cấu hình Client ID: ${(err as Error).message}`);
    }
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !token || !selectedCourseId) return;
    if (demoMode) {
      setDocs((prev) => [
        {
          id: crypto.randomUUID(),
          originalName: file.name,
          status: 'READY',
          pageCount: 12,
          chunkCount: 18,
          errorMessage: null,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      setDocStatusMsg(`[Demo] Đã mô phỏng ingest "${file.name}" qua BullMQ -> READY.`);
      e.target.value = '';
      return;
    }
    setUploading(true);
    setDocStatusMsg(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      await apiFetch(`/courses/${selectedCourseId}/documents`, { method: 'POST', body: formData }, token);
      setDocStatusMsg(`Đã tải lên "${file.name}" và đưa vào hàng đợi BullMQ xử lý.`);
      await refreshCourseData(selectedCourseId, token, user?.role);
    } catch (err) {
      setDocStatusMsg(`Lỗi tải file: ${(err as Error).message}`);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleSendQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim() || !token || !selectedCourseId || streaming) return;

    const q = question.trim();
    setQuestion('');
    setStreaming(true);
    setChatLog((prev) => [...prev, { role: 'user', content: q }, { role: 'assistant', content: '' }]);

    if (demoMode) {
      const result = runDemoRag(q);
      const words = result.answer.split(' ');
      for (let i = 0; i < words.length; i++) {
        await new Promise((r) => setTimeout(r, 18));
        const delta = (i === 0 ? '' : ' ') + words[i];
        setChatLog((prev) => {
          const copy = [...prev];
          const last = copy[copy.length - 1];
          if (last?.role === 'assistant') last.content += delta;
          return copy;
        });
      }
      setChatLog((prev) => {
        const copy = [...prev];
        const last = copy[copy.length - 1];
        if (last?.role === 'assistant') {
          last.citations = result.citations;
          last.guardrailFlags = result.guardrailFlags;
          last.promptVersion = 1;
        }
        return copy;
      });
      setStreaming(false);
      return;
    }

    try {
      await streamRagChat({
        courseId: selectedCourseId,
        question: q,
        sessionId,
        token,
        onMeta: (meta) => {
          setSessionId(meta.sessionId);
          setChatLog((prev) => {
            const copy = [...prev];
            const last = copy[copy.length - 1];
            if (last?.role === 'assistant') last.promptVersion = meta.promptVersion;
            return copy;
          });
        },
        onToken: (delta) => {
          setChatLog((prev) => {
            const copy = [...prev];
            const last = copy[copy.length - 1];
            if (last?.role === 'assistant') last.content += delta;
            return copy;
          });
        },
        onCitations: (payload) => {
          setChatLog((prev) => {
            const copy = [...prev];
            const last = copy[copy.length - 1];
            if (last?.role === 'assistant') {
              if (payload.safeAnswer) last.content = payload.safeAnswer;
              last.citations = payload.citations;
              last.guardrailFlags = payload.guardrailFlags;
            }
            return copy;
          });
        },
      });
    } catch (err) {
      setChatLog((prev) => {
        const copy = [...prev];
        const last = copy[copy.length - 1];
        if (last?.role === 'assistant') last.content = `Lỗi: ${(err as Error).message}`;
        return copy;
      });
    } finally {
      setStreaming(false);
    }
  }

  async function handleScanRisks() {
    if (!token || !selectedCourseId) return;
    if (demoMode) {
      setScanning(true);
      await new Promise((r) => setTimeout(r, 400));
      setAlerts(DEMO_ALERTS);
      setScanning(false);
      return;
    }
    setScanning(true);
    try {
      await apiFetch(`/courses/${selectedCourseId}/risk-alerts/scan`, { method: 'POST' }, token);
      await refreshCourseData(selectedCourseId, token, user?.role);
    } finally {
      setScanning(false);
    }
  }

  async function handleReviewAlert(
    alertId: string,
    status: 'ACKNOWLEDGED' | 'DISMISSED' | 'RESOLVED',
  ) {
    if (!token || !selectedCourseId) return;
    if (demoMode) {
      setAlerts((prev) =>
        prev.map((a) =>
          a.id === alertId
            ? { ...a, status, reviewNote: `Giảng viên cập nhật trạng thái: ${status}` }
            : a,
        ),
      );
      return;
    }
    await apiFetch(
      `/risk-alerts/${alertId}/review`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status, reviewNote: `Giảng viên cập nhật trạng thái: ${status}` }),
      },
      token,
    );
    await refreshCourseData(selectedCourseId, token, user?.role);
  }

  if (!token || !user) {
    return (
      <main className="container" style={{ maxWidth: 480, marginTop: '3rem' }}>
        <div className="card">
          <h1 style={{ marginTop: 0, fontSize: '1.5rem' }}>EduMind AI — CMC Uni</h1>
          <p style={{ color: 'var(--muted)', marginTop: 0 }}>
            Đăng nhập để trải nghiệm Trợ lý học tập Hybrid RAG & Cảnh báo sớm sinh viên.
          </p>

          <form onSubmit={handleLogin}>
            <div className="field">
              <label htmlFor="email">Email CMC Uni</label>
              <span id="email-hint" className="hint">
                Định dạng: ten@cmc.edu.vn
              </span>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailInvalid && e.currentTarget.validity.valid) setEmailInvalid(false);
                }}
                onBlur={(e) => setEmailInvalid(!e.currentTarget.validity.valid)}
                aria-invalid={emailInvalid ? 'true' : 'false'}
                aria-describedby={emailInvalid ? 'email-hint email-error' : 'email-hint'}
              />
              <div id="email-error" className="error-msg">
                <span role="img" aria-label="Lỗi">
                  ❌
                </span>{' '}
                Vui lòng nhập email hợp lệ dạng you@cmc.edu.vn.
              </div>
            </div>

            <div className="field">
              <label htmlFor="password">Mật khẩu</label>
              <span id="password-hint" className="hint">
                Tối thiểu 8 ký tự (mặc định seed: EduMind@2026)
              </span>
              <input
                id="password"
                type="password"
                required
                minLength={8}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-describedby="password-hint"
              />
              <div id="password-error" className="error-msg">
                <span role="img" aria-label="Lỗi">
                  ❌
                </span>{' '}
                Mật khẩu phải có ít nhất 8 ký tự.
              </div>
            </div>

            {authError && (
              <p role="alert" style={{ color: 'var(--danger)', fontSize: '0.9rem' }}>
                {authError}
              </p>
            )}

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button className="btn" type="submit" disabled={authLoading}>
                {authLoading ? 'Đang đăng nhập...' : 'Đăng nhập'}
              </button>
              <button className="btn btn-secondary" type="button" onClick={handleGoogleOAuth}>
                Đăng nhập Google (OAuth 2.0 PKCE)
              </button>
            </div>
          </form>

          <hr style={{ margin: '1.25rem 0', border: 0, borderTop: '1px solid var(--border)' }} />
          <div style={{ fontSize: '0.84rem', color: 'var(--muted)', marginBottom: '1rem' }}>
            <strong>Trải nghiệm ngay trên Vercel (không cần bật Backend):</strong>
            <div style={{ display: 'flex', gap: '0.45rem', marginTop: '0.45rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => enterDemoMode('LECTURER')}
              >
                Vào Demo (Giảng viên)
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => enterDemoMode('STUDENT')}
              >
                Vào Demo (Sinh viên)
              </button>
            </div>
          </div>

          <div style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
            <strong>Điền nhanh tài khoản Backend ({API_BASE}):</strong>
            <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.4rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setEmail('lecturer.ai@cmc.edu.vn')}
              >
                Giảng viên AI
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setEmail('sv001@cmc.edu.vn')}
              >
                Sinh viên 001
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setEmail('admin@cmc.edu.vn')}
              >
                Quản trị viên
              </button>
            </div>
          </div>
        </div>
      </main>
    );
  }

  const isStaff = user.role === 'LECTURER' || user.role === 'ADMIN';

  return (
    <main className="container">
      <header className="header-bar">
        <div>
          <strong style={{ fontSize: '1.15rem' }}>EduMind AI</strong>{' '}
          <span className="badge badge-neutral">{user.role}</span>{' '}
          {demoMode && <span className="badge badge-medium">INTERACTIVE DEMO MODE</span>}
          <div style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
            {user.fullName} ({user.email})
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <label htmlFor="course-select" style={{ fontSize: '0.85rem', fontWeight: 600 }}>
            Môn học:
          </label>
          <select
            id="course-select"
            value={selectedCourseId}
            onChange={(e) => setSelectedCourseId(e.target.value)}
            style={{ padding: '0.45rem 0.65rem', borderRadius: 8, border: '1px solid var(--border)' }}
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.title}
              </option>
            ))}
          </select>

          <button
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setToken(null);
              setUser(null);
              setDemoMode(false);
              setChatLog([]);
            }}
          >
            Đăng xuất
          </button>
        </div>
      </header>

      <nav className="tabs" aria-label="Chức năng chính">
        <button
          className={`tab-btn ${activeTab === 'rag' ? 'active' : ''}`}
          onClick={() => setActiveTab('rag')}
        >
          Trợ lý học tập RAG
        </button>
        <button
          className={`tab-btn ${activeTab === 'docs' ? 'active' : ''}`}
          onClick={() => setActiveTab('docs')}
        >
          Tài liệu môn học ({docs.length})
        </button>
        {isStaff && (
          <button
            className={`tab-btn ${activeTab === 'alerts' ? 'active' : ''}`}
            onClick={() => setActiveTab('alerts')}
          >
            Cảnh báo sớm sinh viên ({alerts.length})
          </button>
        )}
      </nav>

      {activeTab === 'rag' && (
        <section className="card">
          <h2 style={{ marginTop: 0, fontSize: '1.1rem' }}>
            Hỏi đáp tài liệu môn học (Hybrid Search + Citations + OWASP Guardrails)
          </h2>

          <div className="chat-log" aria-live="polite">
            {chatLog.length === 0 && (
              <p style={{ color: 'var(--muted)', margin: 0 }}>
                Hãy đặt câu hỏi về bài giảng môn học. Câu trả lời sẽ stream theo thời gian thực và
                đính kèm nguồn trích dẫn <code>[tài liệu, trang]</code>.
              </p>
            )}
            {chatLog.map((turn, idx) => (
              <div
                key={idx}
                className={`msg ${turn.role === 'user' ? 'msg-user' : 'msg-assistant'}`}
              >
                <div>{turn.content || (streaming ? 'Đang tạo câu trả lời...' : '')}</div>
                {turn.citations && turn.citations.length > 0 && (
                  <div style={{ marginTop: '0.5rem' }}>
                    {turn.citations.map((cit, cIdx) => (
                      <button
                        key={cIdx}
                        type="button"
                        className="citation-chip"
                        onClick={() => setSelectedCitation(cit)}
                      >
                        📄 {cit.fileName} (Trang {cit.pageNumber ?? 1})
                      </button>
                    ))}
                  </div>
                )}
                {turn.guardrailFlags && turn.guardrailFlags.length > 0 && (
                  <div style={{ marginTop: '0.4rem', fontSize: '0.75rem', color: 'var(--warn)' }}>
                    Guardrails: {turn.guardrailFlags.join(', ')}
                  </div>
                )}
              </div>
            ))}
          </div>

          {selectedCitation && (
            <div
              className="card"
              style={{ marginBottom: '0.85rem', background: '#f8fafc', borderColor: '#bfdbfe' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>
                  Nguồn trích dẫn: {selectedCitation.fileName} — Trang{' '}
                  {selectedCitation.pageNumber ?? 1}
                </strong>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setSelectedCitation(null)}
                >
                  Đóng
                </button>
              </div>
              <p style={{ marginBottom: 0, fontSize: '0.9rem' }}>{selectedCitation.excerpt}</p>
            </div>
          )}

          <form onSubmit={handleSendQuestion} style={{ display: 'flex', gap: '0.5rem' }}>
            <input
              type="text"
              placeholder="Ví dụ: Công thức Reciprocal Rank Fusion (RRF) hoạt động thế nào?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={2000}
              style={{
                flex: 1,
                padding: '0.65rem 0.8rem',
                borderRadius: 8,
                border: '1px solid var(--border)',
              }}
            />
            <button className="btn" type="submit" disabled={streaming}>
              {streaming ? 'Đang gửi...' : 'Gửi câu hỏi'}
            </button>
          </form>
        </section>
      )}

      {activeTab === 'docs' && (
        <section className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1rem' }}>
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Kho tài liệu môn học (PDF / DOCX / PPTX / MD)</h2>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => refreshCourseData(selectedCourseId, token, user.role)}
              >
                Làm mới trạng thái
              </button>
              {isStaff && (
                <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                  {uploading ? 'Đang tải...' : '+ Tải tài liệu lên'}
                  <input
                    type="file"
                    accept=".pdf,.docx,.pptx,.md,.txt"
                    onChange={handleUpload}
                    style={{ display: 'none' }}
                    disabled={uploading}
                  />
                </label>
              )}
            </div>
          </div>

          {docStatusMsg && <p style={{ fontSize: '0.9rem', color: 'var(--primary)' }}>{docStatusMsg}</p>}

          <div tabIndex={0} role="region" aria-labelledby="docs-table-caption" className="table-wrapper">
            <table className="data-table">
              <caption id="docs-table-caption">Danh sách tài liệu đã tải lên môn học</caption>
              <thead>
                <tr>
                  <th scope="col">Tên tài liệu</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col">Số trang</th>
                  <th scope="col">Số chunk</th>
                </tr>
              </thead>
              <tbody>
                {docs.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ color: 'var(--muted)' }}>
                      Chưa có tài liệu nào trong môn học này.
                    </td>
                  </tr>
                ) : (
                  docs.map((doc) => (
                    <tr key={doc.id}>
                      <th scope="row">{doc.originalName}</th>
                      <td data-label="Trạng thái">
                        <span
                          className={`badge ${doc.status === 'READY' ? 'badge-ready' : doc.status === 'FAILED' ? 'badge-high' : 'badge-medium'}`}
                        >
                          {doc.status}
                        </span>
                      </td>
                      <td data-label="Số trang">{doc.pageCount ?? '-'}</td>
                      <td data-label="Số chunk">{doc.chunkCount}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'alerts' && isStaff && (
        <section className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1rem' }}>
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>
              Dashboard Cảnh báo sớm sinh viên (Rule Engine + Structured LLM)
            </h2>
            <button className="btn btn-sm" onClick={handleScanRisks} disabled={scanning}>
              {scanning ? 'Đang quét & gọi LLM...' : 'Chạy quét rủi ro ngay'}
            </button>
          </div>

          <div tabIndex={0} role="region" aria-labelledby="alerts-table-caption" className="table-wrapper">
            <table className="data-table">
              <caption id="alerts-table-caption">
                Danh sách sinh viên có dấu hiệu rủi ro học tập cần can thiệp
              </caption>
              <thead>
                <tr>
                  <th scope="col">Sinh viên</th>
                  <th scope="col">Điểm rủi ro</th>
                  <th scope="col">Yếu tố Rule Engine</th>
                  <th scope="col">Giải thích & Gợi ý AI</th>
                  <th scope="col">Trạng thái / Duyệt</th>
                </tr>
              </thead>
              <tbody>
                {alerts.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ color: 'var(--muted)' }}>
                      Chưa có cảnh báo nào. Bấm &quot;Chạy quét rủi ro ngay&quot; để phân tích lớp học.
                    </td>
                  </tr>
                ) : (
                  alerts.map((al) => (
                    <tr key={al.id}>
                      <th scope="row">
                        <div>{al.studentName}</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                          {al.studentCode ?? al.studentId.slice(0, 8)}
                        </div>
                      </th>
                      <td data-label="Điểm rủi ro">
                        <span
                          className={`badge ${al.riskLevel === 'HIGH' ? 'badge-high' : 'badge-medium'}`}
                        >
                          {al.riskLevel} ({al.riskScore}/100)
                        </span>
                      </td>
                      <td data-label="Yếu tố Rule Engine">
                        <ul style={{ margin: 0, paddingLeft: '1.1rem', fontSize: '0.82rem' }}>
                          {al.factors.map((f) => (
                            <li key={f.code}>
                              {f.label} (+{f.contribution})
                            </li>
                          ))}
                        </ul>
                      </td>
                      <td data-label="Giải thích & Gợi ý AI" style={{ fontSize: '0.84rem' }}>
                        {al.aiExplanation ? (
                          <>
                            <p style={{ margin: '0 0 0.35rem 0' }}>{al.aiExplanation.summary}</p>
                            <ul style={{ margin: 0, paddingLeft: '1.1rem', color: 'var(--muted)' }}>
                              {al.aiExplanation.suggestedActions.map((act, idx) => (
                                <li key={idx}>{act}</li>
                              ))}
                            </ul>
                          </>
                        ) : (
                          <span style={{ color: 'var(--muted)' }}>Chưa có giải thích AI</span>
                        )}
                      </td>
                      <td data-label="Trạng thái / Duyệt">
                        <div style={{ marginBottom: '0.4rem' }}>
                          <span className="badge badge-neutral">{al.status}</span>
                        </div>
                        <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => handleReviewAlert(al.id, 'ACKNOWLEDGED')}
                          >
                            Xác nhận
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleReviewAlert(al.id, 'DISMISSED')}
                          >
                            Bác bỏ
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
