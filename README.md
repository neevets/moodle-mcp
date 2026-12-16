# moodle-mcp

![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-compatible-blueviolet)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

An MCP server for browsing Moodle courses, assignments and quizzes. Teachers can also review submissions and release grades.

## Tools

| Tool | What it does |
|---|---|
| `get_courses` | Lists courses by page or looks up a specific `courseId` |
| `get_assignments` | Lists assignments and due dates in the configured course |
| `get_quizzes` | Lists quizzes and their opening and closing times |
| `get_students` | Lists enrolled users with the student role |
| `get_submissions` | Returns submissions and grades, optionally filtered by `assignmentId` or `studentId` |
| `get_submission_content` | Reads the latest submission text and file metadata for a student and assignment |
| `get_quiz_grade` | Looks up a student's best grade for a quiz |
| `provide_feedback` | **Writes to Moodle.** Saves and releases an explicit numeric grade and feedback on the latest attempt |

## Typical workflow

1. Ask for the assignments and quizzes in your course.
2. Ask which deadlines fall in the next seven days.
3. Pick an activity and ask for its description and deadline in your time zone.

## Installation

Use Node.js 22 or later. Run these commands from a terminal.

```sh
git clone https://github.com/neevets/moodle-mcp.git
cd moodle-mcp
npm ci
```

`npm ci` builds the server. Set these environment variables in your MCP client's local secret settings or in the shell that launches it.

| Variable | Value |
|---|---|
| `MOODLE_API_URL` | Full HTTPS endpoint, e.g. `https://school.example/webservice/rest/server.php` |
| `MOODLE_API_TOKEN` | A web service token issued by your Moodle site |
| `MOODLE_COURSE_ID` | A positive course ID, e.g. `42` for `/course/view.php?id=42` |

**Claude Code**

```sh
claude mcp add moodle -- node /absolute/path/to/moodle-mcp/build/index.js
```

**Other local MCP clients**

```json
{
  "mcpServers": {
    "moodle": {
      "command": "node",
      "args": ["/absolute/path/to/moodle-mcp/build/index.js"]
    }
  }
}
```

Replace the path with your local build. If the client does not inherit your shell environment, set all three variables in its server configuration. Restart the client and try `get_assignments`.

## Notes

- The server uses stdio. Keep the token out of Git, chat messages and command arguments.
- Moodle controls which functions your token may call. For browsing, use a read-only token. Review each `provide_feedback` call before approving it.
- `get_courses` looks up courses without switching the configured course. To change it, update `MOODLE_COURSE_ID` and restart the server.
- Run `npm run check` for formatting and lint checks and `npm test` to build and test with simulated Moodle responses.

## Disclaimer

Use this integration only with courses and records you are authorized to access. It is an independent project with no affiliation to Moodle.

Based on [peancor/moodle-mcp-server](https://github.com/peancor/moodle-mcp-server) by [peancor](https://github.com/peancor) and contributors. Original code © 2025 peancor, distributed under the [MIT License](LICENSE).
