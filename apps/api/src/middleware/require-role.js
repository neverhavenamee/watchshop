import { HttpError } from '../lib/errors.js';

// Must run after authenticate. Access is denied unless the role is listed.
export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      throw new HttpError(401, 'Authentication required');
    }
    if (!allowedRoles.includes(req.user.role)) {
      throw new HttpError(403, 'Forbidden');
    }
    next();
  };
}
