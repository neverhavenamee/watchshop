import { HttpError } from '../lib/errors.js';

function parse(schema, input) {
  const result = schema.safeParse(input);

  if (!result.success) {
    // Only field names and messages are returned, never the submitted values.
    const details = result.error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
    throw new HttpError(400, 'Invalid request', details);
  }

  return result.data;
}

// Puts the parsed result in req.validatedBody so handlers never read unchecked input.
export function validateBody(schema) {
  return (req, res, next) => {
    // The body is undefined when the request is not sent as JSON.
    req.validatedBody = parse(schema, req.body ?? {});
    next();
  };
}

// req.query is read-only in Express 5, so the result goes in its own property.
export function validateQuery(schema) {
  return (req, res, next) => {
    req.validatedQuery = parse(schema, req.query);
    next();
  };
}
