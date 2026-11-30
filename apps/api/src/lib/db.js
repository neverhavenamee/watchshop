import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

export function createDb(databaseUrl) {
  return new PrismaClient({
    // Without a connect timeout an unreachable database would leave requests hanging.
    adapter: new PrismaPg({ connectionString: databaseUrl, connectionTimeoutMillis: 3000 }),
  });
}
