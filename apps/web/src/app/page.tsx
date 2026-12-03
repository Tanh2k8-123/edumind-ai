'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import {
  apiFetch,
  AuthUser,
  CitationItem,
  CourseItem,
  DocumentItem,
  RiskAlertItem,
  streamRagChat,
} from '../lib/api';
import { CitationDialog } from '../components/CitationDialog';
import { ThemeToggle } from '../components/ThemeToggle';

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  citations?: CitationItem[];
  guardrailFlags?: string[];
  promptVersion?: number;
}

type TabKey = 'rag' | 'docs' | 'alerts';

const STARTER_PROMPTS = [
  'Công thức Reciprocal Rank Fusion (RRF) hoạt động như thế nào?',
  'Cơ chế bảo vệ OWASP BOLA và RBAC trong hệ thống là gì?',
  'Tóm tắt các điểm chính trong tài liệu môn học này.',
];

const SEED_ACCOUNTS = [
  { label: 'Giảng viên AI', email: 'lecturer.ai@cmc.edu.vn', role: 'LECTURER' },
  { label: 'Sinh viên 001', email: 'sv001@cmc.edu.vn', role: 'STUDENT' },
  { label: 'Quản trị viên', email: 'admin@cmc.edu.vn', role: 'ADMIN' },
] as const;

function StatusBadge({ status, label }: { status: string; label?: string }) {
  const display = label ?? status;
  if (status === 'READY' || status === 'RESOLVED' || status === 'LOW') {
    return (
      <span className="badge badge-ready">
        <span aria-hidden="true">✓</span> {display}
      </span>
    );
  }
  if (status === 'FAILED' || status === 'HIGH') {
    return (
      <span className="badge badge-high">
        <span aria-hidden="true">!</span> {display}
      </span>
    );
  }
  if (status === 'MEDIUM' || status === 'PENDING' || status === 'PROCESSING') {
    return (
      <span className="badge badge-medium">
        <span aria-hidden="true">◐</span> {display}
      </span>
    );
  }
  return (
    <span className="badge badge-neutral">
      <span aria-hidden="true">•</span> {display}
    </span>
  );
}

export default function HomePage() {
  const uid = useId();
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);

  // Login form state
  const [email, setEmail] = useState('lecturer.ai@cmc.edu.vn');
  const [password, setPassword] = useState('EduMind@2026');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const loginFormRef = useRef<HTMLFormElement | null>(null);

  // Workspace state
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<TabKey>('rag');
  const tabRefs = useRef<Partial<Record<TabKey, HTMLButtonElement | null>>>({});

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
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Early Warning
  const [alerts, setAlerts] = useState<RiskAlertItem[]>([]);
  const [scanning, setScanning] = useState(false);

  // Post-interaction ARIA synchronization bridge for :user-invalid (modern-web-guidance: required-field-feedback)
  useEffect(() => {
    const form = loginFormRef.current;
    if (!form) return;

    const supportsUserInvalid =
      typeof window !== 'undefined' && Boolean(window.CSS?.supports?.('selector(:user-invalid)'));
    const dirtyState = new WeakMap<Element, { interacted: boolean; blurred: boolean }>();
    const flagged = new WeakSet<Element>();
    const announced = new WeakSet<Element>();
    let announceTimer: ReturnType<typeof setTimeout> | undefined;

    const linkError = (el: HTMLInputElement, shown: boolean) => {
      const errorId = el.dataset.error;
      if (!errorId) return;
      const ids = (el.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter((id) => id && id !== errorId);
      if (shown) ids.push(errorId);
      if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
      else el.removeAttribute('aria-describedby');
    };

    const announceFieldError = (el: HTMLInputElement) => {
      const errorId = el.dataset.error;
      if (!errorId) return;
      const errorNode = document.getElementById(errorId);
      if (!errorNode) return;
      const labelText = el.labels?.[0]?.textContent?.replace('*', '').trim() ?? '';
      const msg = `${labelText ? `${labelText}: ` : ''}${errorNode.textContent?.trim() ?? ''}`;
      if (announceTimer) clearTimeout(announceTimer);
      setLiveAnnouncement('');
      announceTimer = setTimeout(() => setLiveAnnouncement(msg), 500);
    };

    const syncAria = (target: EventTarget | null, shouldAnnounce = false) => {
      if (!(target instanceof HTMLInputElement)) return;
      let invalid = false;
      if (supportsUserInvalid) {
        invalid = target.matches(':user-invalid');
      } else {
        const st = dirtyState.get(target);
        invalid = Boolean(st?.interacted && st?.blurred && !target.validity.valid);
        target.classList.toggle('user-invalid-fallback', invalid);
        target.classList.toggle('user-valid-fallback', Boolean(st?.blurred && target.validity.valid));
      }

      if (invalid) {
        if (shouldAnnounce && !announced.has(target)) {
          announceFieldError(target);
          announced.add(target);
        }
        target.setAttribute('aria-invalid', 'true');
        linkError(target, true);
        flagged.add(target);
      } else if (flagged.has(target) || target.getAttribute('aria-invalid') !== 'true') {
        target.setAttribute('aria-invalid', 'false');
        linkError(target, false);
        flagged.delete(target);
        announced.delete(target);
      }
    };

    // Start every input at aria-invalid="false" so required fields aren't flagged on load
    form.querySelectorAll<HTMLInputElement>('input').forEach((input) => syncAria(input));

    const onBlur = (e: Event) => {
      if (!supportsUserInvalid && e.target instanceof HTMLInputElement) {
        const st = dirtyState.get(e.target) ?? { interacted: false, blurred: false };
        st.blurred = true;
        dirtyState.set(e.target, st);
      }
      syncAria(e.target, true);
    };
    const onInput = (e: Event) => {
      if (!supportsUserInvalid && e.target instanceof HTMLInputElement) {
        const st = dirtyState.get(e.target) ?? { interacted: false, blurred: false };
        st.interacted = true;
        dirtyState.set(e.target, st);
      }
      syncAria(e.target, false);
    };
    const onInvalid = (e: Event) => {
      if (e.target instanceof HTMLInputElement) {
        dirtyState.set(e.target, { interacted: true, blurred: true });
        announced.add(e.target);
        syncAria(e.target, false);
      }
    };

    form.addEventListener('blur', onBlur, true);
    form.addEventListener('input', onInput);
    form.addEventListener('invalid', onInvalid, true);

    return () => {
      if (announceTimer) clearTimeout(announceTimer);
      form.removeEventListener('blur', onBlur, true);
      form.removeEventListener('input', onInput);
      form.removeEventListener('invalid', onInvalid, true);
    };
  }, [token]);

  useEffect(() => {
    if (!token) return;
    apiFetch<CourseItem[]>('/courses', {}, token)
      .then((list) => {
        setCourses(list);
        if (list.length > 0) setSelectedCourseId(list[0].id);
      })
      .catch((err) => setAuthError((err as Error).message));
  }, [token]);

  useEffect(() => {
    if (!token || !selectedCourseId) return;
    refreshCourseData(selectedCourseId, token, user?.role);
  }, [token, selectedCourseId, user?.role]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [chatLog]);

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
      setActiveTab('rag');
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
    setUploading(true);
    setDocStatusMsg(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      await apiFetch(
        `/courses/${selectedCourseId}/documents`,
        { method: 'POST', body: formData },
        token,
      );
      setDocStatusMsg(`Đã tải lên "${file.name}" và đưa vào hàng đợi BullMQ xử lý.`);
      await refreshCourseData(selectedCourseId, token, user?.role);
    } catch (err) {
      setDocStatusMsg(`Lỗi tải file: ${(err as Error).message}`);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function submitQuestion(rawText: string) {
    const q = rawText.trim();
    if (!q || !token || !selectedCourseId || streaming) return;

    setQuestion('');
    setStreaming(true);
    setChatLog((prev) => [...prev, { role: 'user', content: q }, { role: 'assistant', content: '' }]);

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
        if (last?.role === 'assistant') last.content = `Lỗi kết nối: ${(err as Error).message}`;
        return copy;
      });
    } finally {
      setStreaming(false);
    }
  }

  function handleSendQuestion(e: React.FormEvent) {
    e.preventDefault();
    void submitQuestion(question);
  }

  async function handleScanRisks() {
    if (!token || !selectedCourseId) return;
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

  const selectTab = (key: TabKey) => {
    setActiveTab(key);
    tabRefs.current[key]?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
    });
  };

  /* ========================================================================
     LOGIN VIEW
     ======================================================================== */
  if (!token || !user) {
    const emailId = `${uid}-email`;
    const emailHintId = `${uid}-email-hint`;
    const emailErrorId = `${uid}-email-error`;
    const passId = `${uid}-password`;
    const passHintId = `${uid}-password-hint`;
    const passErrorId = `${uid}-password-error`;

    return (
      <main className="auth-shell">
        <div aria-live="polite" className="visually-hidden">
          {liveAnnouncement}
        </div>

        <section className="auth-card" aria-labelledby="login-heading">
          <div className="auth-top">
            <div className="brand-lockup">
              <div className="brand-mark" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M12 3 2 8.5 12 14l10-5.5L12 3z" />
                  <path d="M6 11v5.5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V11" />
                </svg>
              </div>
              <div>
                <h1 id="login-heading" className="brand-title">
                  EduMind AI
                </h1>
                <p className="brand-subtitle">Trợ lý Hybrid RAG &amp; Cảnh báo sớm sinh viên</p>
              </div>
            </div>
            <ThemeToggle />
          </div>

          <p className="form-legend">
            Các trường có dấu <span aria-hidden="true" className="req-star">*</span> là bắt buộc.
          </p>

          <form ref={loginFormRef} onSubmit={handleLogin}>
            <div className="field">
              <label htmlFor={emailId}>
                Email CMC Uni <span aria-hidden="true" className="req-star">*</span>
              </label>
              <span id={emailHintId} className="hint">
                Định dạng: ten@cmc.edu.vn
              </span>
              <input
                id={emailId}
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-describedby={emailHintId}
                data-error={emailErrorId}
              />
              <div id={emailErrorId} className="error-msg">
                <span role="img" aria-label="Lỗi">
                  ⚠
                </span>
                <span>Vui lòng nhập email hợp lệ dạng you@cmc.edu.vn.</span>
              </div>
            </div>

            <div className="field">
              <label htmlFor={passId}>
                Mật khẩu <span aria-hidden="true" className="req-star">*</span>
              </label>
              <span id={passHintId} className="hint">
                Tối thiểu 8 ký tự (mật khẩu seed local: EduMind@2026)
              </span>
              <div className="input-row">
                <input
                  id={passId}
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-describedby={passHintId}
                  data-error={passErrorId}
                />
                <button
                  type="button"
                  className="toggle-pass-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? 'Ẩn' : 'Hiện'}
                </button>
              </div>
              <div id={passErrorId} className="error-msg">
                <span role="img" aria-label="Lỗi">
                  ⚠
                </span>
                <span>Mật khẩu phải có ít nhất 8 ký tự.</span>
              </div>
            </div>

            {authError && (
              <div role="alert" className="alert-banner alert-banner-danger">
                <span aria-hidden="true">⚠</span>
                <span>{authError}</span>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              <button className="btn btn-full" type="submit" disabled={authLoading}>
                {authLoading ? 'Đang đăng nhập...' : 'Đăng nhập'}
              </button>
              <button
                className="btn btn-secondary btn-full"
                type="button"
                onClick={handleGoogleOAuth}
              >
                Đăng nhập Google (OAuth 2.0 PKCE)
              </button>
            </div>
          </form>

          <div className="auth-divider">Tài khoản seed local</div>

          <div className="seed-box">
            <p className="seed-box-title">Chọn nhanh tài khoản đã khởi tạo bằng pnpm db:seed:</p>
            <div className="seed-grid">
              {SEED_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword('EduMind@2026');
                  }}
                >
                  {acc.label}
                </button>
              ))}
            </div>
          </div>
        </section>
      </main>
    );
  }

  /* ========================================================================
     MAIN WORKSPACE VIEW
     ======================================================================== */
  const isStaff = user.role === 'LECTURER' || user.role === 'ADMIN';
  const activeCourse = courses.find((c) => c.id === selectedCourseId);
  const readyDocCount = docs.filter((d) => d.status === 'READY').length;
  const highRiskCount = alerts.filter((a) => a.riskLevel === 'HIGH').length;

  const visibleTabs: Array<{ key: TabKey; label: string; count?: number }> = [
    { key: 'rag', label: 'Trợ lý học tập RAG' },
    { key: 'docs', label: 'Tài liệu môn học', count: docs.length },
    ...(isStaff ? [{ key: 'alerts' as TabKey, label: 'Cảnh báo sớm sinh viên', count: alerts.length }] : []),
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = visibleTabs.findIndex((t) => t.key === activeTab);
    if (idx < 0) return;
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % visibleTabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + visibleTabs.length) % visibleTabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = visibleTabs.length - 1;
    else return;

    e.preventDefault();
    const nextKey = visibleTabs[nextIdx].key;
    selectTab(nextKey);
    tabRefs.current[nextKey]?.focus();
  };

  const tablistAttrs: Record<string, unknown> = { focusgroup: 'tablist nomemory' };

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <div className="brand-mark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M12 3 2 8.5 12 14l10-5.5L12 3z" />
              <path d="M6 11v5.5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V11" />
            </svg>
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '1.08rem', letterSpacing: '-0.01em' }}>EduMind AI</strong>
              <span className="badge badge-primary">{user.role}</span>
            </div>
            <div className="user-meta">
              <span>{user.fullName}</span>
              <span aria-hidden="true">·</span>
              <span>{user.email}</span>
            </div>
          </div>
        </div>

        <div className="topbar-controls">
          <div className="course-picker">
            <label htmlFor="course-select">Môn học</label>
            <select
              id="course-select"
              className="select-control"
              value={selectedCourseId}
              onChange={(e) => {
                setSelectedCourseId(e.target.value);
                setSessionId(undefined);
                setChatLog([]);
              }}
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.title}
                </option>
              ))}
            </select>
          </div>

          <ThemeToggle />

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setToken(null);
              setUser(null);
              setChatLog([]);
              setSelectedCitation(null);
            }}
          >
            Đăng xuất
          </button>
        </div>
      </header>

      {activeCourse && (
        <section className="course-strip" aria-label="Thông tin môn học hiện tại">
          <div>
            <h1 className="course-strip-title">
              <span>{activeCourse.code}</span>
              <span aria-hidden="true">—</span>
              <span>{activeCourse.title}</span>
              <span className="badge badge-neutral">{activeCourse.semester}</span>
            </h1>
            {activeCourse.description && (
              <p className="course-strip-desc">{activeCourse.description}</p>
            )}
          </div>
          <div className="stat-row">
            <span className="stat-pill">
              Tài liệu sẵn sàng: <strong>{readyDocCount}/{docs.length}</strong>
            </span>
            {isStaff && (
              <span className="stat-pill">
                Cảnh báo rủi ro cao: <strong>{highRiskCount}</strong>
              </span>
            )}
          </div>
        </section>
      )}

      <div className="tabs-container">
        <div
          role="tablist"
          aria-label="Chức năng chính"
          className="tablist"
          onKeyDown={handleTabKeyDown}
          {...tablistAttrs}
        >
          {visibleTabs.map((tab) => {
            const isSelected = activeTab === tab.key;
            const tabExtra: Record<string, unknown> = isSelected ? { focusgroupstart: '' } : {};
            return (
              <button
                key={tab.key}
                ref={(el) => {
                  tabRefs.current[tab.key] = el;
                }}
                type="button"
                role="tab"
                id={`tab-${tab.key}`}
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                className="tab-item"
                onClick={() => selectTab(tab.key)}
                {...tabExtra}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && <span className="tab-count">{tab.count}</span>}
              </button>
            );
          })}
        </div>

        {/* Panel 1: RAG Study Assistant */}
        <div
          role="tabpanel"
          aria-labelledby="tab-rag"
          className="tab-panel"
          hidden={activeTab !== 'rag'}
        >
          <section className="panel-surface">
            <div className="panel-header">
              <div>
                <h2 className="panel-heading">Hỏi đáp tài liệu môn học (Hybrid RAG)</h2>
                <p className="panel-subtext">
                  Tìm kiếm kết hợp pgvector + Full-Text Search (RRF), trả lời streaming kèm trích dẫn trang và OWASP Guardrails.
                </p>
              </div>
              {chatLog.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setChatLog([]);
                    setSessionId(undefined);
                  }}
                >
                  Cuộc trò chuyện mới
                </button>
              )}
            </div>

            <div className="chat-log" aria-live="polite">
              {chatLog.length === 0 ? (
                <div className="chat-empty">
                  <h3>Đặt câu hỏi về giáo trình môn học</h3>
                  <p>
                    Hệ thống chỉ trả lời dựa trên tài liệu của môn học bạn được phân quyền và đính kèm
                    nguồn trích dẫn cụ thể.
                  </p>
                  <div className="prompt-chips">
                    {STARTER_PROMPTS.map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        className="prompt-chip"
                        onClick={() => void submitQuestion(sample)}
                        disabled={streaming}
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                chatLog.map((turn, idx) => (
                  <div
                    key={idx}
                    className={`msg ${turn.role === 'user' ? 'msg-user' : 'msg-assistant'}`}
                  >
                    <div>{turn.content || (streaming ? 'Đang tổng hợp câu trả lời...' : '')}</div>

                    {turn.citations && turn.citations.length > 0 && (
                      <div className="msg-meta">
                        {turn.citations.map((cit, cIdx) => (
                          <button
                            key={cIdx}
                            type="button"
                            className="citation-chip"
                            onClick={() => setSelectedCitation(cit)}
                          >
                            <span aria-hidden="true">📄</span>
                            <span>
                              {cit.fileName} (Tr. {cit.pageNumber ?? 1})
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    {turn.guardrailFlags && turn.guardrailFlags.length > 0 && (
                      <div className="guardrail-note">
                        <span aria-hidden="true">🛡</span>
                        <span>Guardrails: {turn.guardrailFlags.join(', ')}</span>
                      </div>
                    )}
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>

            <form className="composer-form" onSubmit={handleSendQuestion}>
              <label htmlFor="rag-question-input" className="visually-hidden">
                Nhập câu hỏi về tài liệu môn học
              </label>
              <textarea
                id="rag-question-input"
                className="composer-input"
                rows={1}
                placeholder="Đặt câu hỏi về bài giảng (Enter để gửi, Shift+Enter để xuống dòng)..."
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void submitQuestion(question);
                  }
                }}
                maxLength={2000}
              />
              <button className="btn" type="submit" disabled={streaming || !question.trim()}>
                {streaming ? 'Đang gửi...' : 'Gửi'}
              </button>
            </form>
          </section>
        </div>

        {/* Panel 2: Course Documents */}
        <div
          role="tabpanel"
          aria-labelledby="tab-docs"
          className="tab-panel"
          hidden={activeTab !== 'docs'}
        >
          <section className="panel-surface">
            <div className="panel-header">
              <div>
                <h2 className="panel-heading">Kho tài liệu môn học</h2>
                <p className="panel-subtext">
                  Hỗ trợ PDF, DOCX, PPTX, Markdown và TXT — xử lý bất đồng bộ qua BullMQ Worker.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => refreshCourseData(selectedCourseId, token, user.role)}
                >
                  Làm mới
                </button>
                {isStaff && (
                  <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                    <span>{uploading ? 'Đang tải lên...' : '+ Tải tài liệu lên'}</span>
                    <input
                      type="file"
                      accept=".pdf,.docx,.pptx,.md,.txt"
                      onChange={handleUpload}
                      className="visually-hidden"
                      disabled={uploading}
                    />
                  </label>
                )}
              </div>
            </div>

            {docStatusMsg && (
              <div role="status" className="alert-banner alert-banner-info">
                <span aria-hidden="true">ℹ</span>
                <span>{docStatusMsg}</span>
              </div>
            )}

            <div
              tabIndex={0}
              role="region"
              aria-labelledby="docs-table-caption"
              className="table-wrapper"
            >
              <table className="data-table docs-table">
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
                        <td>
                          <StatusBadge status={doc.status} />
                        </td>
                        <td>{doc.pageCount ?? '—'}</td>
                        <td>{doc.chunkCount}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Panel 3: Early Warning Alerts (Staff Only) */}
        {isStaff && (
          <div
            role="tabpanel"
            aria-labelledby="tab-alerts"
            className="tab-panel"
            hidden={activeTab !== 'alerts'}
          >
            <section className="panel-surface">
              <div className="panel-header">
                <div>
                  <h2 className="panel-heading">Cảnh báo sớm sinh viên</h2>
                  <p className="panel-subtext">
                    Chấm điểm rủi ro định lượng (Rule Engine) kết hợp gợi ý can thiệp có cấu trúc từ LLM.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={handleScanRisks}
                  disabled={scanning}
                >
                  {scanning ? 'Đang quét & phân tích...' : 'Chạy quét rủi ro ngay'}
                </button>
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-labelledby="alerts-table-caption"
                className="table-wrapper"
              >
                <table className="data-table alerts-table">
                  <caption id="alerts-table-caption">
                    Danh sách sinh viên có dấu hiệu rủi ro học tập cần can thiệp
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Sinh viên</th>
                      <th scope="col">Mức rủi ro</th>
                      <th scope="col">Yếu tố Rule Engine</th>
                      <th scope="col">Giải thích &amp; Gợi ý AI</th>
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
                            <div style={{ fontSize: '0.8rem', color: 'var(--muted)', fontWeight: 400 }}>
                              {al.studentCode ?? al.studentId.slice(0, 8)}
                            </div>
                          </th>
                          <td>
                            <StatusBadge
                              status={al.riskLevel}
                              label={`${al.riskLevel} (${al.riskScore}/100)`}
                            />
                          </td>
                          <td>
                            <ul className="factor-list">
                              {al.factors.map((f) => (
                                <li key={f.code}>
                                  {f.label} (+{f.contribution})
                                </li>
                              ))}
                            </ul>
                          </td>
                          <td style={{ fontSize: '0.85rem' }}>
                            {al.aiExplanation ? (
                              <>
                                <p style={{ margin: '0 0 0.35rem' }}>{al.aiExplanation.summary}</p>
                                <ul className="factor-list" style={{ color: 'var(--muted)' }}>
                                  {al.aiExplanation.suggestedActions.map((act, idx) => (
                                    <li key={idx}>{act}</li>
                                  ))}
                                </ul>
                              </>
                            ) : (
                              <span style={{ color: 'var(--muted)' }}>Chưa có giải thích AI</span>
                            )}
                          </td>
                          <td>
                            <StatusBadge status={al.status} />
                            <div className="action-stack">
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
                                onClick={() => handleReviewAlert(al.id, 'RESOLVED')}
                              >
                                Đã xử lý
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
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
          </div>
        )}
      </div>

      {/* Native top-layer citation modal dialog */}
      <CitationDialog citation={selectedCitation} onClose={() => setSelectedCitation(null)} />
    </main>
  );
}
