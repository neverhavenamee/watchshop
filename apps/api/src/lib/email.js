import { z } from 'zod';

// Stored in lower case so one address cannot register twice with different casing.
export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
