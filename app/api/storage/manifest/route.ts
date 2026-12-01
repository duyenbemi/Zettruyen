import { NextResponse } from 'next/server';
import { readManifestFile } from '@/lib/appwrite-manifest-store';

/**
 * Serves the live public Appwrite CDN manifest (public bucket/project IDs and
 * public file IDs only — contains zero secrets or PII) so background-synced
 * chapters become available to the UI immediately without requiring a rebuild.
 */
export async function GET() {
  try {
    const manifest = await readManifestFile();
    return NextResponse.json(manifest, {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch {
    return NextResponse.json(
      {
        endpoint: 'https://sgp.cloud.appwrite.io/v1',
        bucketId: '6b0bf31c0006d51df023',
        projectId: '',
        updatedAt: '',
        mangas: {},
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  }
}
