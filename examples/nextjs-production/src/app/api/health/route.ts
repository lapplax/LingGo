import { NextResponse } from 'next/server';
import { ensureStartupRecoveryOnce } from '@/lib/linggo-adapter/config';
import { isMySqlAvailable } from '@/lib/prisma';

export async function GET() {
  const dbReady = await isMySqlAvailable();
  if (dbReady) {
    await ensureStartupRecoveryOnce();
  }
  return NextResponse.json({
    ok: dbReady,
    service: 'linggo-nextjs-production',
    mysql: dbReady,
  });
}
