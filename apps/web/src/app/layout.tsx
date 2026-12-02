import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'EduMind AI — Trợ lý Học tập & Cảnh báo Sớm Sinh viên',
  description:
    'Applied-AI Learning Platform với Hybrid RAG (pgvector + FTS), OWASP LLM Guardrails và Cảnh báo sớm sinh viên.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
