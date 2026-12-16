import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Call } from './api.js';
import { moodle } from './moodle.js';

const id = z.number().int().positive();
const target = { studentId: id, assignmentId: id };
const read = { readOnlyHint: true };

async function result(data: Promise<unknown>) {
  try {
    const value = await data;
    const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    return { content: [{ type: 'text' as const, text }] };
  } catch (error) {
    if (!(error instanceof z.ZodError)) throw error;
    throw new Error('Unexpected response format from Moodle.');
  }
}

export function createServer(call: Call, courseId: number) {
  const server = new McpServer({ name: 'moodle-mcp', version: '0.1.0' });
  const api = moodle(call, courseId);

  server.registerTool(
    'get_courses',
    {
      description: 'List courses by page or retrieve one course by ID.',
      annotations: read,
      inputSchema: {
        courseId: id.optional(),
        page: z.number().int().nonnegative().optional(),
        limit: id.optional(),
      },
    },
    (args) => result(api.getCourses(args)),
  );

  server.registerTool(
    'get_students',
    {
      description: 'List students enrolled in the configured course.',
      annotations: read,
    },
    () => result(api.getStudents()),
  );

  server.registerTool(
    'get_assignments',
    {
      description: 'List assignments in the configured course.',
      annotations: read,
    },
    () => result(api.getAssignments()),
  );

  server.registerTool(
    'get_quizzes',
    {
      description: 'List quizzes in the configured course.',
      annotations: read,
    },
    () => result(api.getQuizzes()),
  );

  server.registerTool(
    'get_submissions',
    {
      description: 'List submissions and grades, optionally filtered by assignment or student.',
      annotations: read,
      inputSchema: { studentId: id.optional(), assignmentId: id.optional() },
    },
    (args) => result(api.getSubmissions(args)),
  );

  server.registerTool(
    'get_submission_content',
    {
      description: 'Read the text and file metadata for a submission.',
      annotations: read,
      inputSchema: target,
    },
    (args) => result(api.getSubmissionContent(args)),
  );

  server.registerTool(
    'get_quiz_grade',
    {
      description: 'Read the best quiz grade for a student.',
      annotations: read,
      inputSchema: { quizId: id, studentId: id },
    },
    (args) => result(api.getQuizGrade(args)),
  );

  server.registerTool(
    'provide_feedback',
    {
      description:
        'Save and release an explicit grade and feedback on the latest assignment attempt.',
      annotations: { readOnlyHint: false, destructiveHint: true },
      inputSchema: {
        ...target,
        grade: z.number().nonnegative(),
        feedback: z.string().trim().min(1),
      },
    },
    (args) => result(api.provideFeedback(args)),
  );

  return server;
}
