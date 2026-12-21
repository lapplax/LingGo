import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  __linggoProdPrisma?: PrismaClient;
};

export function getPrismaClient(): PrismaClient | null {
  if (!process.env.LINGGO_TEST_DATABASE_URL?.trim()) {
    return null;
  }
  if (!globalForPrisma.__linggoProdPrisma) {
    globalForPrisma.__linggoProdPrisma = new PrismaClient();
  }
  return globalForPrisma.__linggoProdPrisma;
}

export async function isMySqlAvailable(): Promise<boolean> {
  const client = getPrismaClient();
  if (!client) return false;
  try {
    await client.$queryRawUnsafe('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
