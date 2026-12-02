import { CandidateChunk, fuseWithRrf } from './rrf';

const makeChunk = (id: string, extra: Partial<CandidateChunk> = {}): CandidateChunk => ({
  chunkId: id,
  documentId: '11111111-1111-1111-1111-111111111111',
  fileName: 'notes.pdf',
  pageNumber: 1,
  chunkIndex: 0,
  heading: null,
  content: `Content for ${id}`,
  ...extra,
});

describe('fuseWithRrf', () => {
  it('promotes chunks appearing in both vector and FTS rankings above single-signal hits', () => {
    const vectorHits = [
      makeChunk('c1', { vectorSimilarity: 0.91 }),
      makeChunk('c2', { vectorSimilarity: 0.85 }),
      makeChunk('c3', { vectorSimilarity: 0.8 }),
    ];
    const ftsHits = [
      makeChunk('c4', { ftsRank: 0.95 }),
      makeChunk('c2', { ftsRank: 0.7 }),
    ];

    const fused = fuseWithRrf(vectorHits, ftsHits, 60, 3);
    expect(fused[0].chunkId).toBe('c2'); // Present in both -> highest combined RRF
    expect(fused).toHaveLength(3);
  });

  it('handles empty FTS results gracefully', () => {
    const vectorHits = [makeChunk('c1', { vectorSimilarity: 0.88 })];
    const fused = fuseWithRrf(vectorHits, [], 60, 5);
    expect(fused).toHaveLength(1);
    expect(fused[0].chunkId).toBe('c1');
  });
});
