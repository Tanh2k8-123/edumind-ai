import { RAG_DEFAULTS } from '@edumind/shared';
import { ParsedPage } from '../parsers/document-parser';

export interface DocumentChunkItem {
  chunkIndex: number;
  pageNumber: number;
  heading: string | null;
  content: string;
  tokenCount: number;
}

export interface ChunkingOptions {
  targetTokens?: number;
  overlapTokens?: number;
}

const HEADING_PATTERNS: RegExp[] = [
  /^#{1,6}\s+(.+)$/, // Markdown heading
  /^(?:chương|phần|mục|bài|chapter|section)\s+\d+[\s.:–-]+(.+)$/i,
  /^\d+(?:\.\d+){0,3}\.?\s+[A-ZÀ-Ỹ][^\n]{2,110}$/, // Numbered academic section e.g. "2.1 Hybrid Search"
];

export function estimateTokens(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  // Vietnamese/English mixed text averages ~1.35 tokens per whitespace-delimited word
  return Math.max(1, Math.ceil(words * 1.35));
}

function detectHeading(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 140) return null;
  for (const regex of HEADING_PATTERNS) {
    if (regex.test(trimmed)) {
      return trimmed.replace(/^#{1,6}\s+/, '').trim();
    }
  }
  return null;
}

/**
 * Heading-aware chunking with sliding-window token overlap.
 * Preserves exact pageNumber and nearest structural heading for every chunk.
 */
export function chunkPagesHeadingAware(
  pages: ParsedPage[],
  options: ChunkingOptions = {},
): DocumentChunkItem[] {
  const targetTokens = options.targetTokens ?? RAG_DEFAULTS.CHUNK_TARGET_TOKENS;
  const overlapTokens = options.overlapTokens ?? RAG_DEFAULTS.CHUNK_OVERLAP_TOKENS;

  const chunks: DocumentChunkItem[] = [];
  let activeHeading: string | null = null;

  for (const page of pages) {
    const lines = page.text.split(/\r?\n/);
    const sections: Array<{ heading: string | null; body: string }> = [];
    let currentBody: string[] = [];

    for (const line of lines) {
      const heading = detectHeading(line);
      if (heading) {
        if (currentBody.join('\n').trim().length > 0) {
          sections.push({ heading: activeHeading, body: currentBody.join('\n').trim() });
          currentBody = [];
        }
        activeHeading = heading;
        currentBody.push(heading);
      } else {
        currentBody.push(line);
      }
    }
    if (currentBody.join('\n').trim().length > 0) {
      sections.push({ heading: activeHeading, body: currentBody.join('\n').trim() });
    }

    for (const section of sections) {
      const sectionTokens = estimateTokens(section.body);
      if (sectionTokens <= targetTokens) {
        chunks.push({
          chunkIndex: chunks.length,
          pageNumber: page.pageNumber,
          heading: section.heading,
          content: section.body,
          tokenCount: sectionTokens,
        });
        continue;
      }

      // Split oversized sections on sentence/word boundaries with overlap
      const words = section.body.split(/\s+/).filter(Boolean);
      const wordsPerChunk = Math.max(40, Math.floor(targetTokens / 1.35));
      const overlapWords = Math.max(10, Math.floor(overlapTokens / 1.35));
      const step = Math.max(1, wordsPerChunk - overlapWords);

      for (let start = 0; start < words.length; start += step) {
        const slice = words.slice(start, start + wordsPerChunk).join(' ').trim();
        if (!slice) break;
        chunks.push({
          chunkIndex: chunks.length,
          pageNumber: page.pageNumber,
          heading: section.heading,
          content: slice,
          tokenCount: estimateTokens(slice),
        });
        if (start + wordsPerChunk >= words.length) break;
      }
    }
  }

  return chunks;
}
