import { HttpError } from '../lib/errors.js';
import { publicUserFields } from '../services/users.js';

export function createAuthenticate({ db, tokens }) {
  return async (req, res, next) => {
    const [scheme, token, ...rest] = (req.get('authorization') ?? '').split(' ');
    const isBearer = scheme.toLowerCase() === 'bearer' && token && rest.length === 0;
    const userId = isBearer ? tokens.verify(token) : null;

    // The user is read on every request so that deleting an account or changing
    // its role takes effect immediately, not when the token expires.
    const user = userId
      ? await db.user.findUnique({ where: { id: userId }, select: publicUserFields })
      : null;

    if (!user) {
      res.set('WWW-Authenticate', 'Bearer');
      throw new HttpError(401, 'Authentication required');
    }

    req.user = user;
    next();
  };
}
