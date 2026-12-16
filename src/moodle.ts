import { z } from 'zod';
import type { Call } from './api.js';

const student = z.object({
  id: z.number(),
  username: z.string().optional(),
  firstname: z.string().optional(),
  lastname: z.string().optional(),
  email: z.string().optional(),
  roles: z.array(z.object({ shortname: z.string() })).default([]),
});
const assignment = z.looseObject({ id: z.number(), name: z.string() });
const submissions = z.object({
  assignmentid: z.number(),
  submissions: z.array(
    z.object({
      userid: z.number(),
      status: z.string(),
      timemodified: z.number(),
    }),
  ),
});
const grades = z.object({
  assignmentid: z.number(),
  grades: z.array(
    z.object({
      userid: z.number(),
      grade: z.union([z.string(), z.number()]).nullable(),
    }),
  ),
});
const plugin = z.object({
  type: z.string(),
  editorfields: z.array(z.object({ name: z.string(), text: z.string() })).optional(),
  fileareas: z
    .array(
      z.object({
        area: z.string(),
        files: z.array(
          z.object({
            filename: z.string(),
            fileurl: z.string(),
            filesize: z.number(),
            mimetype: z.string().optional(),
          }),
        ),
      }),
    )
    .optional(),
});
const submission = z.object({
  status: z.string().optional(),
  timemodified: z.number().optional(),
  plugins: z.array(plugin).optional(),
});
const status = z.object({
  submission: submission.nullish(),
  lastattempt: z.object({ submission: submission.nullish() }).nullish(),
});

type Target = { studentId: number; assignmentId: number };

export function moodle(call: Call, courseId: number) {
  const course = { 'courseids[0]': courseId };

  async function getAssignments() {
    const response = await call('mod_assign_get_assignments', course);
    const schema = z.object({ courses: z.array(z.object({ assignments: z.array(assignment) })) });
    return schema.parse(response).courses[0]?.assignments ?? [];
  }

  async function getSubmissions(filter: Partial<Target>) {
    const targets = (await getAssignments()).filter(
      ({ id }) => !filter.assignmentId || id === filter.assignmentId,
    );
    if (!targets.length) return 'No se encontraron tareas para el criterio especificado.';

    // Both endpoints accept an array of IDs. Match by ID even if the responses are reordered.
    const ids = Object.fromEntries(targets.map(({ id }, index) => [`assignmentids[${index}]`, id]));
    const [submitted, graded] = await Promise.all([
      call('mod_assign_get_submissions', ids),
      call('mod_assign_get_grades', ids),
    ]);
    const results = z.object({ assignments: z.array(submissions) }).parse(submitted);
    const scores = z.object({ assignments: z.array(grades) }).parse(graded);
    const byAssignment = new Map(results.assignments.map((a) => [a.assignmentid, a.submissions]));
    const marks = new Map(scores.assignments.map((a) => [a.assignmentid, a.grades]));
    return targets.map(({ id, name }) => {
      const byUser = new Map(marks.get(id)?.map((g) => [g.userid, g.grade]));
      const entries = (byAssignment.get(id) ?? [])
        .filter((s) => !filter.studentId || s.userid === filter.studentId)
        .map((s) => ({
          userid: s.userid,
          status: s.status,
          timemodified: new Date(s.timemodified * 1000).toISOString(),
          grade: byUser.get(s.userid) ?? 'No calificado',
        }));
      return {
        assignment: name,
        assignmentId: id,
        submissions: entries.length ? entries : 'No hay entregas',
      };
    });
  }

  async function getSubmissionContent({ assignmentId, studentId }: Target) {
    const data = status.parse(
      await call('mod_assign_get_submission_status', { assignid: assignmentId, userid: studentId }),
    );
    const attempt = data.lastattempt?.submission ?? data.submission;
    const plugins = attempt?.plugins ?? [];
    const text =
      plugins
        .find((p) => p.type === 'onlinetext')
        ?.editorfields?.find((f) => f.name === 'onlinetext')?.text ?? '';
    const uploads =
      plugins.find((p) => p.type === 'file')?.fileareas?.find((f) => f.area === 'submission_files')
        ?.files ?? [];
    const files = uploads.map(({ mimetype, ...file }) => ({ ...file, filetype: mimetype }));
    return {
      assignment: assignmentId,
      userid: studentId,
      status: attempt?.status ?? 'unknown',
      submissiontext: text,
      plugins: [
        { type: 'onlinetext', content: text },
        { type: 'file', files },
      ],
      timemodified: attempt?.timemodified ?? 0,
    };
  }

  return {
    getAssignments,
    getSubmissions,
    getSubmissionContent,
    getCourses({
      courseId,
      page = 0,
      limit = 10,
    }: {
      courseId?: number;
      page?: number;
      limit?: number;
    }) {
      return courseId
        ? call('core_course_get_courses', { 'options[ids][0]': courseId })
        : call('core_course_search_courses', {
            criterianame: 'search',
            criteriavalue: ' ',
            page,
            perpage: limit,
          });
    },
    async getStudents() {
      const data = await call('core_enrol_get_enrolled_users', { courseid: courseId });
      return z
        .array(student)
        .parse(data)
        .filter((s) => s.roles.some((r) => r.shortname === 'student'))
        .map(({ roles: _roles, ...profile }) => profile);
    },
    async getQuizzes() {
      const data = await call('mod_quiz_get_quizzes_by_courses', course);
      return z.object({ quizzes: z.array(z.record(z.string(), z.unknown())) }).parse(data).quizzes;
    },
    async getQuizGrade({ quizId, studentId }: { quizId: number; studentId: number }) {
      const data = await call('mod_quiz_get_user_best_grade', {
        quizid: quizId,
        userid: studentId,
      });
      const result = z
        .object({ hasgrade: z.boolean(), grade: z.union([z.string(), z.number()]).nullish() })
        .parse(data);
      return {
        quizId,
        studentId,
        hasGrade: result.hasgrade,
        grade: result.hasgrade ? result.grade : 'No calificado',
      };
    },
    async provideFeedback({
      assignmentId,
      studentId,
      grade,
      feedback,
    }: Target & { grade: number; feedback: string }) {
      await call('mod_assign_save_grade', {
        assignmentid: assignmentId,
        userid: studentId,
        grade,
        attemptnumber: -1,
        addattempt: 0,
        workflowstate: 'released',
        applytoall: 0,
        'plugindata[assignfeedbackcomments_editor][text]': feedback,
        'plugindata[assignfeedbackcomments_editor][format]': 1,
      });
      return `Feedback proporcionado correctamente para el estudiante ${studentId} en la tarea ${assignmentId}.`;
    },
  };
}
