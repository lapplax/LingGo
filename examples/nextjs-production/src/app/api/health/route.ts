import { isMySqlAvailable } from '@/lib/prisma';

export async function GET() {
  const authConfigured = process.env.LINGGO_ENABLE_TEST_AUTH === '1';
  const dbOk = await isMySqlAvailable();
  const ok = authConfigured && dbOk;
  return Response.json(
    {
      ok,
      authConfigured,
      dbOk,
    },
    { status: ok ? 200 : 503 }
  );
}
