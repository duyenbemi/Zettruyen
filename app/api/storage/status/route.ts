import { NextResponse } from 'next/server';
import { getAppwriteStatus } from '@/lib/appwrite';

export async function GET() {
  return NextResponse.json(getAppwriteStatus(), {
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}
