import { chunkPagesHeadingAware } from './chunker.service';

describe('chunkPagesHeadingAware', () => {
  it('detects Vietnamese and Markdown headings and preserves page numbers', () => {
    const chunks = chunkPagesHeadingAware([
      {
        pageNumber: 1,
        text: [
          '# 1. Giới thiệu về RAG',
          'Retrieval-Augmented Generation giúp giảm ảo giác của mô hình ngôn ngữ.',
          '## 1.2 Hybrid Search',
          'Kết hợp pgvector và PostgreSQL Full-Text Search bằng công thức RRF.',
        ].join('\n'),
      },
      {
        pageNumber: 2,
        text: 'Tiếp tục nội dung về RRF ở trang 2 với tham số k = 60.',
      },
    ]);

    expect(chunks.length).toBe(3);
    expect(chunks[0].heading).toBe('1. Giới thiệu về RAG');
    expect(chunks[0].pageNumber).toBe(1);
    expect(chunks[1].heading).toBe('1.2 Hybrid Search');
    expect(chunks[2].heading).toBe('1.2 Hybrid Search'); // Carries heading across pages
    expect(chunks[2].pageNumber).toBe(2);
  });

  it('splits long sections with token overlap so boundary terms are preserved', () => {
    const longBody = Array.from({ length: 600 }, (_, i) => `word${i}`).join(' ');
    const chunks = chunkPagesHeadingAware(
      [{ pageNumber: 5, text: `# Long Section\n${longBody}` }],
      { targetTokens: 200, overlapTokens: 40 },
    );

    expect(chunks.length).toBeGreaterThan(2);
    // Verify overlap between chunk 0 end and chunk 1 start
    const c0Words = chunks[0].content.split(/\s+/);
    const tailWord = c0Words[c0Words.length - 1];
    expect(chunks[1].content).toContain(tailWord);
    expect(chunks.every((c) => c.pageNumber === 5)).toBe(true);
  });
});
