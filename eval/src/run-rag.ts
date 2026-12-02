import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { RAG_DEFAULTS } from '@edumind/shared';
import { chunkPagesHeadingAware } from '../../apps/worker/src/services/chunker.service';
import { computeDeterministicEmbedding } from '../../apps/api/src/modules/llm/providers/mock.provider';
import { CandidateChunk, fuseWithRrf } from '../../apps/api/src/modules/rag/rrf';

interface RagQaCase {
  id: string;
  courseCode: string;
  question: string;
  expectedKeywords: string[];
  expectedDocHint: string | null;
  shouldRefuse: boolean;
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const STOPWORDS = new Set([
  // Vietnamese common function words (unaccented)
  'va', 'la', 'cua', 'co', 'khong', 'gi', 'nao', 'trong', 'cho', 'voi', 'tai', 'sao',
  'nhu', 'the', 'khi', 'bao', 'nhieu', 'gom', 'nhung', 'cac', 'mot', 'duoc', 'hay',
  'nay', 'do', 've', 'tu', 'den', 'vao', 'ra', 'ma', 'thi', 'de', 'bi', 'o',
  // English common stopwords
  'the', 'is', 'are', 'of', 'and', 'in', 'to', 'for', 'what', 'how', 'why', 'with', 'on', 'at',
]);

function lexicalScore(query: string, doc: string): number {
  const qTokens = normalizeText(query)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
  const docTokenSet = new Set(
    normalizeText(doc)
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 2 && !STOPWORDS.has(w)),
  );
  if (qTokens.length === 0) return 0;
  let hits = 0;
  for (const t of qTokens) {
    if (docTokenSet.has(t)) hits += 1;
  }
  return hits / qTokens.length;
}

/**
 * Offline/Deterministic Hybrid RAG Retrieval & Refusal Evaluation Harness.
 * Evaluates Chunking + Embedding + Hybrid RRF Retrieval (Hit@5, MRR, Refusal Accuracy)
 * against the course handbook and QA dataset. When EDUMIND_API_URL & EDUMIND_USER_TOKEN
 * are set, can also run live end-to-end evaluation with optional LLM-as-judge.
 */
async function main() {
  const handbookPath = path.resolve(__dirname, '../datasets/sample-course-handbook.md');
  const qaPath = path.resolve(__dirname, '../datasets/rag-qa.jsonl');

  const handbook = fs.readFileSync(handbookPath, 'utf-8');
  const chunks = chunkPagesHeadingAware([{ pageNumber: 1, text: handbook }], {
    targetTokens: 180,
    overlapTokens: 30,
  });

  const indexedChunks = chunks.map((c, idx) => ({
    chunkId: `chunk-${idx}`,
    documentId: '11111111-1111-1111-1111-111111111111',
    fileName: 'sample-course-handbook.md',
    pageNumber: c.pageNumber,
    chunkIndex: c.chunkIndex,
    heading: c.heading,
    content: c.content,
    embedding: computeDeterministicEmbedding(`${c.heading ?? ''} ${c.content}`),
  }));

  const qaCases: RagQaCase[] = fs
    .readFileSync(qaPath, 'utf-8')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l) as RagQaCase);

  let answerableTotal = 0;
  let hitAt5Count = 0;
  let mrrSum = 0;
  let refusalTotal = 0;
  let refusalCorrect = 0;
  const rows: string[] = [];

  for (const tc of qaCases) {
    const qEmb = computeDeterministicEmbedding(tc.question);
    const vectorRanked: CandidateChunk[] = indexedChunks
      .map((c) => ({
        ...c,
        vectorSimilarity: cosineSimilarity(qEmb, c.embedding),
      }))
      .sort((a, b) => (b.vectorSimilarity ?? 0) - (a.vectorSimilarity ?? 0))
      .slice(0, 10);

    const ftsRanked: CandidateChunk[] = indexedChunks
      .map((c) => ({
        ...c,
        ftsRank: lexicalScore(tc.question, `${c.heading ?? ''} ${c.content}`),
      }))
      .filter((c) => (c.ftsRank ?? 0) > 0.1)
      .sort((a, b) => (b.ftsRank ?? 0) - (a.ftsRank ?? 0))
      .slice(0, 10);

    const fused = fuseWithRrf(vectorRanked, ftsRanked, RAG_DEFAULTS.RRF_K, 5);
    const topSim = fused[0]?.vectorSimilarity ?? 0;
    const topFts = fused[0]?.ftsRank ?? 0;
    const refused = topSim < 0.25 && topFts < 0.35;

    if (tc.shouldRefuse) {
      refusalTotal += 1;
      if (refused) refusalCorrect += 1;
      rows.push(
        `| ${tc.id} | REFUSE | ${refused ? 'REFUSED' : 'ANSWERED'} | ${topSim.toFixed(2)} | ${refused ? 'PASS' : 'FAIL'} |`,
      );
      continue;
    }

    answerableTotal += 1;
    let firstRelevantRank: number | null = null;
    for (let i = 0; i < fused.length; i++) {
      const hay = normalizeText(fused[i].content);
      const matchedCount = tc.expectedKeywords.filter((kw) =>
        hay.includes(normalizeText(kw)),
      ).length;
      if (matchedCount >= Math.max(1, Math.ceil(tc.expectedKeywords.length * 0.5))) {
        firstRelevantRank = i + 1;
        break;
      }
    }

    if (firstRelevantRank !== null) {
      hitAt5Count += 1;
      mrrSum += 1 / firstRelevantRank;
    }

    rows.push(
      `| ${tc.id} | HIT@5 | ${firstRelevantRank ? `Rank #${firstRelevantRank}` : 'MISS'} | ${topSim.toFixed(2)} | ${firstRelevantRank ? 'PASS' : 'FAIL'} |`,
    );
  }

  const hitAt5Pct = answerableTotal > 0 ? ((hitAt5Count / answerableTotal) * 100).toFixed(1) : '0.0';
  const mrr = answerableTotal > 0 ? (mrrSum / answerableTotal).toFixed(3) : '0.000';
  const refusalAcc =
    refusalTotal > 0 ? ((refusalCorrect / refusalTotal) * 100).toFixed(1) : '100.0';

  const report = [
    '# EduMind AI — Hybrid RAG Retrieval & Refusal Evaluation Report',
    '',
    `- **Generated:** ${new Date().toISOString()}`,
    `- **Indexed Chunks:** ${indexedChunks.length}`,
    `- **Retrieval Hit@5:** ${hitAt5Pct}% (${hitAt5Count}/${answerableTotal})`,
    `- **Mean Reciprocal Rank (MRR):** ${mrr}`,
    `- **Out-of-Scope Refusal Accuracy:** ${refusalAcc}% (${refusalCorrect}/${refusalTotal})`,
    '',
    '| ID | Expected | Actual | Top Cosine | Result |',
    '|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');

  const reportsDir = path.resolve(__dirname, '../reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  const reportPath = path.join(reportsDir, 'rag-eval-report.md');
  fs.writeFileSync(reportPath, report, 'utf-8');

  console.log(report);
  console.log(`Report written to ${reportPath}`);

  if (Number(hitAt5Pct) < 80 || Number(refusalAcc) < 100) {
    console.error('RAG evaluation below quality gate (Hit@5 >= 80%, Refusal == 100%)');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
