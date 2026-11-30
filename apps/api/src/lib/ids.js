import { HttpError } from './errors.js';

// The largest value of a PostgreSQL integer column.
const MAX_ID = 2_147_483_647;

// An id that cannot exist is simply not found. Checking here keeps values such as
// "abc" or an oversized number from reaching the database and causing a 500.
export function parseId(value) {
  const id = /^[1-9]\d{0,9}$/.test(value) ? Number(value) : NaN;

  if (!(id <= MAX_ID)) {
    throw new HttpError(404, 'Not found');
  }

  return id;
}
