import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ApiHttpError, EduMindApiClient } from '../api-client';

function formatToolError(err: unknown) {
  if (err instanceof ApiHttpError) {
    return {
      isError: true as const,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              error: err.code,
              statusCode: err.statusCode,
              message: err.message,
              hint:
                err.statusCode === 403
                  ? 'Access denied by EduMind backend RBAC policy for the authenticated user.'
                  : undefined,
            },
            null,
            2,
          ),
        },
      ],
    };
  }
  return {
    isError: true as const,
    content: [{ type: 'text' as const, text: `Tool error: ${(err as Error).message}` }],
  };
}

export function registerEduMindTools(server: McpServer, api: EduMindApiClient): void {
  // Bind to preserve `this` on McpServer while avoiding TS2589 generic recursion with Zod v3.24
  const registerTool = server.tool.bind(server) as (...args: unknown[]) => unknown;

  // 1. list_my_courses
  registerTool(
    'list_my_courses',
    'List university courses accessible to the authenticated user (scoped by RBAC role and enrollment).',
    {},
    async () => {
      try {
        const courses = await api.get<unknown[]>('/courses');
        return {
          content: [{ type: 'text', text: JSON.stringify(courses, null, 2) }],
        };
      } catch (err) {
        return formatToolError(err);
      }
    },
  );

  // 2. search_course_docs
  registerTool(
    'search_course_docs',
    'Search course study materials using Hybrid Search (pgvector + PostgreSQL FTS + RRF) and return grounded excerpts with citations [doc:<id>, p.<page>].',
    {
      courseId: z.string().uuid().describe('UUID of the course to search within'),
      query: z.string().min(2).max(500).describe('Question or keywords to search for'),
      topK: z.number().int().min(1).max(10).optional().describe('Max number of cited chunks (default 5)'),
    },
    async ({ courseId, query, topK }: { courseId: string; query: string; topK?: number }) => {
      try {
        const data = await api.post(`/courses/${courseId}/rag/search`, {
          query,
          topK: topK ?? 5,
        });
        return {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        };
      } catch (err) {
        return formatToolError(err);
      }
    },
  );

  // 3. get_student_risk
  registerTool(
    'get_student_risk',
    'Retrieve deterministic early-warning risk score, risk factors, and AI intervention suggestions for a student in a course. Enforces RBAC (students can only query their own studentId).',
    {
      courseId: z.string().uuid().describe('UUID of the course'),
      studentId: z.string().uuid().describe('UUID of the target student'),
    },
    async ({ courseId, studentId }: { courseId: string; studentId: string }) => {
      try {
        const data = await api.get(`/courses/${courseId}/students/${studentId}/risk`);
        return {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        };
      } catch (err) {
        return formatToolError(err);
      }
    },
  );

  // 4. list_assignments
  registerTool(
    'list_assignments',
    'List assignments, descriptions, and due dates for a course accessible to the authenticated user.',
    {
      courseId: z.string().uuid().describe('UUID of the course'),
    },
    async ({ courseId }: { courseId: string }) => {
      try {
        const data = await api.get(`/courses/${courseId}/assignments`);
        return {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        };
      } catch (err) {
        return formatToolError(err);
      }
    },
  );

  // 5. get_course_overview
  registerTool(
    'get_course_overview',
    'Get course metadata and summary statistics (enrolled students, indexed documents, assignments, active risk alerts).',
    {
      courseId: z.string().uuid().describe('UUID of the course'),
    },
    async ({ courseId }: { courseId: string }) => {
      try {
        const data = await api.get(`/courses/${courseId}/overview`);
        return {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        };
      } catch (err) {
        return formatToolError(err);
      }
    },
  );
}
