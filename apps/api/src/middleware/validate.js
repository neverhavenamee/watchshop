import { HttpError } from '../lib/errors.js';

// Puts the parsed result in req.validatedBody so handlers never read unchecked input.
export function validateBody(schema) {
  return (req, res, next) => {
    // The body is undefined when the request is not sent as JSON.
    const result = schema.safeParse(req.body ?? {});

    if (!result.success) {
      // Only field names and messages are returned, never the submitted values.
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }));
      throw new HttpError(400, 'Invalid request', details);
    }

    req.validatedBody = result.data;
    next();
  };
}
