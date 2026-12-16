import { z } from 'zod';

const config = z.object({
  MOODLE_API_URL: z.url({ protocol: /^https$/ }).refine((value) => {
    const url = new URL(value);
    return !url.username && !url.password && !url.search && !url.hash;
  }),
  MOODLE_API_TOKEN: z.string().trim().min(1),
  MOODLE_COURSE_ID: z.coerce.number().int().positive(),
});

export function configuration(env = process.env) {
  const result = config.safeParse(env);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.'));
    throw new Error(`Missing or invalid Moodle configuration: ${fields.join(', ')}`);
  }
  return result.data;
}

type Fields = Record<string, string | number>;
export type Call = (method: string, fields: Fields) => Promise<unknown>;

export function createApi(settings: z.infer<typeof config>, request = fetch): Call {
  return async (method, fields) => {
    const body = new URLSearchParams({
      wsfunction: method,
      wstoken: settings.MOODLE_API_TOKEN,
      moodlewsrestformat: 'json',
    });
    for (const [key, value] of Object.entries(fields)) body.set(key, String(value));

    // Keep credentials out of URLs, redirects and error logs.
    let response: Response;
    let data: unknown;
    try {
      response = await request(settings.MOODLE_API_URL, {
        method: 'POST',
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw new Error();
      data = await response.json();
    } catch {
      throw new Error('Moodle request failed. Check the URL and connection.');
    }
    // Moodle can return an exception in a successful HTTP response.
    if (data && typeof data === 'object' && ('exception' in data || 'errorcode' in data)) {
      throw new Error(`Moodle rejected ${method}. Check the token and course permissions.`);
    }
    return data;
  };
}
