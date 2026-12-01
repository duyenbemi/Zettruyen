import fs from 'node:fs/promises';
import path from 'node:path';

export interface AppwriteManifestData {
  endpoint: string;
  bucketId: string;
  projectId: string;
  updatedAt: string;
  mangas: Record<
    string,
    {
      coverFileId?: string;
      chapters: Record<string, string[]>;
    }
  >;
}

const MANIFEST_PATH = path.resolve(process.cwd(), 'lib/appwrite-manifest.json');
let writeChain: Promise<void> = Promise.resolve();

export async function readManifestFile(): Promise<AppwriteManifestData> {
  try {
    const raw = await fs.readFile(MANIFEST_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AppwriteManifestData>;
    return {
      endpoint: parsed.endpoint ?? 'https://sgp.cloud.appwrite.io/v1',
      bucketId: parsed.bucketId ?? '6b0bf31c0006d51df023',
      projectId: parsed.projectId ?? '',
      updatedAt: parsed.updatedAt ?? '',
      mangas: parsed.mangas ?? {},
    };
  } catch {
    return {
      endpoint: 'https://sgp.cloud.appwrite.io/v1',
      bucketId: '6b0bf31c0006d51df023',
      projectId: '',
      updatedAt: '',
      mangas: {},
    };
  }
}

/**
 * Serialized best-effort persistence of mirrored Appwrite public file IDs into
 * lib/appwrite-manifest.json (contains only public IDs, never any API keys).
 */
export function recordManifestEntry(params: {
  endpoint: string;
  bucketId: string;
  projectId: string;
  slug: string;
  chapterNum: number;
  fileIds: string[];
}): Promise<void> {
  writeChain = writeChain
    .then(async () => {
      const manifest = await readManifestFile();
      manifest.endpoint = params.endpoint;
      manifest.bucketId = params.bucketId;
      manifest.projectId = params.projectId;
      manifest.updatedAt = new Date().toISOString();

      if (!manifest.mangas[params.slug]) {
        manifest.mangas[params.slug] = { coverFileId: '', chapters: {} };
      }

      if (params.chapterNum < 0) {
        manifest.mangas[params.slug].coverFileId = params.fileIds[0] ?? '';
      } else {
        manifest.mangas[params.slug].chapters[String(params.chapterNum)] =
          params.fileIds;
      }

      await fs.writeFile(
        MANIFEST_PATH,
        `${JSON.stringify(manifest, null, 2)}\n`,
        'utf8'
      );
    })
    .catch(() => {
      // Non-fatal on read-only production filesystems; Firestore still holds the source of truth
    });

  return writeChain;
}
