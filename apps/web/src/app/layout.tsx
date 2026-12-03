import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'EduMind AI — Trợ lý Học tập & Cảnh báo Sớm Sinh viên',
  description:
    'Nền tảng học tập Applied-AI chạy local với Hybrid RAG (pgvector + FTS), OWASP LLM Guardrails và Cảnh báo sớm sinh viên.',
};

const COLOR_SCHEME_INIT_SCRIPT =
  'try{var s=localStorage.getItem("color-scheme");if(s==="light"||s==="dark"){document.querySelector(\'meta[name="color-scheme"]\').content=s;}}catch(e){}';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script dangerouslySetInnerHTML={{ __html: COLOR_SCHEME_INIT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
