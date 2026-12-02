import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ApiHttpError, EduMindApiClient } from '../api-client';
import { registerEduMindTools } from './register-tools';

describe('registerEduMindTools (RBAC-aware MCP Server)', () => {
  const registeredTools = new Map<
    string,
    (args: Record<string, unknown>) => Promise<{ isError?: boolean; content: Array<{ text: string }> }>
  >();

  const fakeServer = {
    tool: jest.fn((name: string, _desc: string, _schema: unknown, handler: never) => {
      registeredTools.set(name, handler);
    }),
  } as unknown as McpServer;

  const mockApi: jest.Mocked<EduMindApiClient> = {
    get: jest.fn(),
    post: jest.fn(),
  };

  beforeEach(() => {
    registeredTools.clear();
    jest.clearAllMocks();
    registerEduMindTools(fakeServer, mockApi);
  });

  it('registers all 5 LMS/RAG/Early-Warning MCP tools', () => {
    expect(Array.from(registeredTools.keys())).toEqual([
      'list_my_courses',
      'search_course_docs',
      'get_student_risk',
      'list_assignments',
      'get_course_overview',
    ]);
  });

  it('calls hybrid search API and returns cited chunks for search_course_docs', async () => {
    mockApi.post.mockResolvedValueOnce({
      query: 'pgvector',
      results: [{ documentId: 'doc-1', pageNumber: 4, excerpt: 'HNSW index' }],
    });

    const handler = registeredTools.get('search_course_docs')!;
    const res = await handler({
      courseId: '11111111-1111-1111-1111-111111111111',
      query: 'pgvector',
      topK: 5,
    });

    expect(res.isError).toBeUndefined();
    expect(mockApi.post).toHaveBeenCalledWith(
      '/courses/11111111-1111-1111-1111-111111111111/rag/search',
      { query: 'pgvector', topK: 5 },
    );
    expect(res.content[0].text).toContain('HNSW index');
  });

  it('surfaces 403 RBAC denial cleanly when a student tries to view another student risk', async () => {
    mockApi.get.mockRejectedValueOnce(
      new ApiHttpError(
        403,
        'RESOURCE_ACCESS_DENIED',
        'Students may only view their own early-warning risk report',
      ),
    );

    const handler = registeredTools.get('get_student_risk')!;
    const res = await handler({
      courseId: '11111111-1111-1111-1111-111111111111',
      studentId: '22222222-2222-2222-2222-222222222222',
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain('RESOURCE_ACCESS_DENIED');
    expect(res.content[0].text).toContain('Access denied by EduMind backend RBAC policy');
  });
});
