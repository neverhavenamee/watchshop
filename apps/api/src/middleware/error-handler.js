import { HttpError } from '../lib/errors.js';

// Fixed messages: the messages from the body parser can quote parts of the request.
const bodyParserMessages = {
  'entity.parse.failed': 'Malformed JSON',
  'entity.too.large': 'Request body too large',
};

export function notFound(req, res) {
  res.status(404).json({ error: 'Not found' });
}

// Express recognizes an error handler by its four parameters.
export function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message, details: error.details });
    return;
  }

  // Client errors raised by Express and its body parser. They are not logged as
  // objects because the parser attaches the raw body, which may hold a password.
  if (error.status >= 400 && error.status < 500) {
    const message = bodyParserMessages[error.type] ?? 'Bad request';
    res.status(error.status).json({ error: message });
    return;
  }

  // Anything else is a bug or an outage: log it, but tell the client nothing.
  req.log.error({ err: error }, 'unhandled error');
  res.status(500).json({ error: 'Internal server error' });
}
