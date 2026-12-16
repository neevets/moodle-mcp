import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { configuration, createApi } from '../build/api.js';
import { createServer } from '../build/server.js';

const env = {
  MOODLE_API_URL: 'https://example.invalid/webservice/rest/server.php',
  MOODLE_API_TOKEN: 'private-test-value',
  MOODLE_COURSE_ID: '42',
};
const settings = configuration(env);

async function connect(t, responses) {
  const calls = [];
  const server = createServer(async (method, fields) => {
    calls.push({ method, fields });
    assert.ok(Object.hasOwn(responses, method), method);
    return responses[method];
  }, settings.MOODLE_COURSE_ID);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1' });
  t.after(async () => {
    await client.close();
    await server.close();
  });
  await server.connect(b);
  await client.connect(a);
  async function run(name, args = {}) {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, result.content[0].text);
    return JSON.parse(result.content[0].text);
  }
  return { calls, run, client };
}

test('stdio exposes the eight tools without connecting to Moodle', async (t) => {
  const client = new Client({ name: 'test', version: '1' });
  t.after(() => client.close());
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: ['build/index.js'], env }),
  );
  const { tools } = await client.listTools();
  assert.equal(tools.length, 8);
  assert.deepEqual(
    tools.filter((tool) => !tool.annotations.readOnlyHint).map((tool) => tool.name),
    ['provide_feedback'],
  );
});

test('reject invalid settings without echoing the secret', () => {
  for (const bad of [
    { MOODLE_API_URL: 'http://example.org' },
    { MOODLE_COURSE_ID: '-2' },
    { MOODLE_API_TOKEN: ' ' },
  ]) {
    assert.throws(
      () => configuration({ ...env, ...bad }),
      (error) =>
        error.message.includes(Object.keys(bad)[0]) &&
        !error.message.includes(env.MOODLE_API_TOKEN),
    );
  }
});

test('post fields without putting credentials in the URL or following redirects', async () => {
  let captured;
  const call = createApi(settings, async (url, init) => {
    captured = { url, init };
    return Response.json({ quizzes: [] });
  });
  await call('mod_quiz_get_quizzes_by_courses', { 'courseids[0]': 42 });
  assert.equal(captured.url, env.MOODLE_API_URL);
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.redirect, 'error');
  assert.equal(captured.init.body.get('wstoken'), env.MOODLE_API_TOKEN);
  assert.equal(captured.init.body.get('courseids[0]'), '42');
});

test('HTTP and Moodle errors do not leak response details', async () => {
  for (const status of [200, 403]) {
    const call = createApi(settings, async () =>
      Response.json({ exception: 'error', message: env.MOODLE_API_TOKEN }, { status }),
    );
    await assert.rejects(
      call('mod_assign_save_grade', {}),
      (error) =>
        error.message.startsWith('Moodle') && !error.message.includes(env.MOODLE_API_TOKEN),
    );
  }
});

const assignments = {
  courses: [
    {
      assignments: [
        { id: 2, name: 'A' },
        { id: 3, name: 'B' },
      ],
    },
  ],
};
test('read courses, assigned activities and student profiles', async (t) => {
  const { run, calls } = await connect(t, {
    core_course_search_courses: { courses: [] },
    core_course_get_courses: [{ id: 42 }],
    core_enrol_get_enrolled_users: [
      { id: 4, roles: [{ shortname: 'student' }], extra: 'omit' },
      { id: 5 },
    ],
    mod_assign_get_assignments: assignments,
    mod_quiz_get_quizzes_by_courses: { quizzes: [{ id: 13 }] },
    mod_quiz_get_user_best_grade: { hasgrade: true, grade: 0 },
  });
  await run('get_courses', { page: 1, limit: 8 });
  assert.equal(calls[0].fields.perpage, 8);
  assert.deepEqual(await run('get_courses', { courseId: 42 }), [{ id: 42 }]);
  assert.deepEqual(await run('get_students'), [{ id: 4 }]);
  assert.deepEqual(await run('get_assignments'), assignments.courses[0].assignments);
  assert.deepEqual(await run('get_quizzes'), [{ id: 13 }]);
  assert.equal((await run('get_quiz_grade', { quizId: 13, studentId: 4 })).grade, 0);
});

test('batch by assignment ID, filter students and keep a zero grade', async (t) => {
  const submission = { userid: 4, status: 'submitted', timemodified: 10 };
  const { run, calls } = await connect(t, {
    mod_assign_get_assignments: assignments,
    mod_assign_get_submissions: {
      assignments: [
        { assignmentid: 3, submissions: [] },
        { assignmentid: 2, submissions: [submission, { ...submission, userid: 5 }] },
      ],
    },
    mod_assign_get_grades: {
      assignments: [
        { assignmentid: 2, grades: [{ userid: 4, grade: 0 }] },
        { assignmentid: 3, grades: [{ userid: 4, grade: 5 }] },
      ],
    },
  });
  const result = await run('get_submissions', { studentId: 4 });
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[1].fields, { 'assignmentids[0]': 2, 'assignmentids[1]': 3 });
  assert.equal(result[0].submissions.length, 1);
  assert.equal(result[0].submissions[0].grade, 0);
  assert.equal(result[1].submissions, 'No hay entregas');
});

test('extract text and files from the latest submission', async (t) => {
  const { run } = await connect(t, {
    mod_assign_get_submission_status: {
      lastattempt: {
        submission: {
          status: 'submitted',
          timemodified: 55,
          plugins: [
            { type: 'onlinetext', editorfields: [{ name: 'onlinetext', text: 'Task' }] },
            {
              type: 'file',
              fileareas: [
                {
                  area: 'submission_files',
                  files: [
                    { filename: 'note', fileurl: 'https://example.invalid/note', filesize: 1 },
                  ],
                },
              ],
            },
          ],
        },
      },
    },
  });
  const result = await run('get_submission_content', { studentId: 4, assignmentId: 2 });
  assert.equal(result.status, 'submitted');
  assert.equal(result.timemodified, 55);
  assert.equal(result.submissiontext, 'Task');
  assert.equal(result.plugins[1].files[0].filename, 'note');
});

test('a missing grade never writes zero, an explicit zero works', async (t) => {
  const { client, calls } = await connect(t, { mod_assign_save_grade: null });
  const submit = (extra) =>
    client.callTool({
      name: 'provide_feedback',
      arguments: { studentId: 4, assignmentId: 2, feedback: 'Review', ...extra },
    });
  assert.equal((await submit({})).isError, true);
  assert.equal(calls.length, 0);
  assert.ok(!(await submit({ grade: 0 })).isError);
  assert.equal(calls[0].fields.grade, 0);
  assert.equal(calls[0].fields['plugindata[assignfeedbackcomments_editor][text]'], 'Review');
});
