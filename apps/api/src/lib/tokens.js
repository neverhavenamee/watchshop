import jwt from 'jsonwebtoken';

const ALGORITHM = 'HS256';
const ISSUER = 'watchshop-api';
const AUDIENCE = 'watchshop-web';

export function createTokenService({ secret, ttlSeconds }) {
  return {
    ttlSeconds,

    // Only the user id goes in: a JWT is readable by anyone who holds it.
    sign(userId) {
      return jwt.sign({}, secret, {
        algorithm: ALGORITHM,
        issuer: ISSUER,
        audience: AUDIENCE,
        subject: String(userId),
        expiresIn: ttlSeconds,
      });
    },

    // Returns the user id, or null for any token that must not be trusted.
    verify(token) {
      try {
        const payload = jwt.verify(token, secret, {
          // The algorithm is fixed here, never taken from the token header.
          algorithms: [ALGORITHM],
          issuer: ISSUER,
          audience: AUDIENCE,
          // Also rejects old tokens that were signed without an expiry.
          maxAge: ttlSeconds,
        });
        const userId = Number(payload.sub);
        return Number.isSafeInteger(userId) && userId > 0 ? userId : null;
      } catch (error) {
        // Expired and not-yet-valid errors are subclasses of JsonWebTokenError.
        if (error instanceof jwt.JsonWebTokenError) {
          return null;
        }
        throw error;
      }
    },
  };
}
