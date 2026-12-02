import fs from 'node:fs/promises';
import AdmZip from 'adm-zip';
import mammoth from 'mammoth';
import pdfParse from 'pdf-parse';

export interface ParsedPage {
  pageNumber: number;
  text: string;
}

export interface ParsedDocument {
  pages: ParsedPage[];
  pageCount: number;
}

/**
 * Multi-format academic document parser preserving exact page/slide numbers
 * so RAG citations can reference [doc:<id>, p.<pageNumber>].
 */
export async function parseDocumentFile(
  filePath: string,
  mimeType: string,
): Promise<ParsedDocument> {
  const buffer = await fs.readFile(filePath);

  if (mimeType === 'application/pdf') {
    return parsePdfWithPages(buffer);
  }

  if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    const res = await mammoth.extractRawText({ buffer });
    const raw = res.value.trim();
    // Split DOCX into synthetic pages (~3000 chars per page) if no explicit form-feed breaks
    const segments = raw.split(/\f/).filter((s) => s.trim().length > 0);
    const pages: ParsedPage[] =
      segments.length > 1
        ? segments.map((text, idx) => ({ pageNumber: idx + 1, text: text.trim() }))
        : splitIntoSyntheticPages(raw, 3000);
    return { pages, pageCount: pages.length };
  }

  if (mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation') {
    return parsePptxSlides(buffer);
  }

  // Plain text / Markdown
  const text = buffer.toString('utf-8').trim();
  const pages = splitIntoSyntheticPages(text, 3500);
  return { pages, pageCount: pages.length };
}

async function parsePdfWithPages(buffer: Buffer): Promise<ParsedDocument> {
  const pages: ParsedPage[] = [];
  let pageCounter = 0;

  await pdfParse(buffer, {
    pagerender: async (pageData: { getTextContent: () => Promise<{ items: Array<{ str?: string }> }> }) => {
      pageCounter += 1;
      const content = await pageData.getTextContent();
      const pageText = content.items
        .map((item) => item.str ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      pages.push({ pageNumber: pageCounter, text: pageText });
      return pageText;
    },
  });

  const nonEmpty = pages.filter((p) => p.text.length > 0);
  return { pages: nonEmpty, pageCount: Math.max(pageCounter, nonEmpty.length) };
}

function parsePptxSlides(buffer: Buffer): ParsedDocument {
  const zip = new AdmZip(buffer);
  const slideEntries = zip
    .getEntries()
    .filter((entry) => /^ppt\/slides\/slide\d+\.xml$/i.test(entry.entryName))
    .sort((a, b) => {
      const numA = Number(a.entryName.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
      const numB = Number(b.entryName.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
      return numA - numB;
    });

  const pages: ParsedPage[] = [];
  for (const entry of slideEntries) {
    const slideNumber = Number(entry.entryName.match(/slide(\d+)\.xml/i)?.[1] ?? pages.length + 1);
    const xml = entry.getData().toString('utf-8');
    // Extract <a:t> text runs from DrawingML XML
    const textMatches = Array.from(xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)).map((m) =>
      decodeXmlEntities(m[1]),
    );
    const slideText = textMatches.join(' ').replace(/\s+/g, ' ').trim();
    if (slideText.length > 0) {
      pages.push({ pageNumber: slideNumber, text: slideText });
    }
  }

  return { pages, pageCount: slideEntries.length || pages.length };
}

function splitIntoSyntheticPages(text: string, charsPerPage: number): ParsedPage[] {
  if (!text) return [];
  const paragraphs = text.split(/\n{2,}/);
  const pages: ParsedPage[] = [];
  let current = '';

  for (const para of paragraphs) {
    if (current.length + para.length > charsPerPage && current.length > 0) {
      pages.push({ pageNumber: pages.length + 1, text: current.trim() });
      current = para;
    } else {
      current = current ? `${current}\n\n${para}` : para;
    }
  }
  if (current.trim()) {
    pages.push({ pageNumber: pages.length + 1, text: current.trim() });
  }
  return pages;
}

function decodeXmlEntities(text: string): string {
  return text
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'");
}
