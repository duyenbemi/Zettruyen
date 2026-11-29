import crypto from 'node:crypto';
import firebaseConfig from '../firebase-applet-config.json';
import { isAllowedCdnUrl } from './zettruyen';
import { buildAppwritePublicUrl, type AppwriteStatusResponse } from './types';

const OWNER_EMAIL = 'zapstu204@gmail.com';
const DEFAULT_BUCKET_ID = '6b0bf31c0006d51df023';
const DEFAULT_BUCKET_NAME = 'zimg';
const DEFAULT_ENDPOINT = 'https://cloud.appwrite.io/v1';

export interface AppwriteServerConfig {
  apiKey: string;
  projectId: string;
  endpoint: string;
  bucketId: string;
  bucketName: string;
}

export function getAppwriteConfig(): AppwriteServerConfig {
  const apiKey = (process.env.APP_WRITE_API_KEY ?? '').trim();
  const projectId = (process.env.APPWRITE_PROJECT_ID ?? '').trim();
  const rawEndpoint = (process.env.APPWRITE_ENDPOINT ?? DEFAULT_ENDPOINT).trim();
  const endpoint = rawEndpoint.replace(/\/+$/, '');
  const bucketId = (process.env.APPWRITE_BUCKET_ID ?? DEFAULT_BUCKET_ID).trim();

  return {
    apiKey,
    projectId,
    endpoint,
    bucketId,
    bucketName: DEFAULT_BUCKET_NAME,
  };
}

export function getAppwriteStatus(): AppwriteStatusResponse {
  const cfg = getAppwriteConfig();
  const missingFields: string[] = [];
  if (!cfg.apiKey) missingFields.push('APP_WRITE_API_KEY');
  if (!cfg.projectId) missingFields.push('APPWRITE_PROJECT_ID');

  return {
    configured: Boolean(cfg.apiKey && cfg.projectId && cfg.bucketId),
    hasApiKey: Boolean(cfg.apiKey),
    hasProjectId: Boolean(cfg.projectId),
    projectId: cfg.projectId,
    bucketId: cfg.bucketId,
    bucketName: cfg.bucketName,
    endpoint: cfg.endpoint,
    missingFields,
  };
}

/**
 * Verifies the caller's Firebase Auth ID token against Firebase Identity Toolkit
 * and confirms it belongs to the verified owner email.
 */
export async function verifyOwnerRequest(request: Request): Promise<{
  ok: boolean;
  uid?: string;
  error?: string;
}> {
  const authHeader = request.headers.get('authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return { ok: false, error: 'Thiếu mã xác thực người dùng.' };
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) {
    return { ok: false, error: 'Mã xác thực không hợp lệ.' };
  }

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!res.ok) {
      return { ok: false, error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' };
    }
    const data = (await res.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
      }>;
    };
    const user = data.users?.[0];
    if (
      !user?.localId ||
      (user.email ?? '').toLowerCase() !== OWNER_EMAIL.toLowerCase() ||
      user.emailVerified !== true
    ) {
      return { ok: false, error: 'Chỉ chủ sở hữu mới có quyền đồng bộ lưu trữ.' };
    }
    return { ok: true, uid: user.localId };
  } catch {
    return { ok: false, error: 'Không thể xác minh phiên đăng nhập.' };
  }
}

/**
 * Deterministic Appwrite File ID (<= 36 chars, allowed charset [a-zA-Z0-9._-]).
 * Ensures re-running sync skips duplicates cleanly and stays idempotent.
 */
export function makeDeterministicFileId(
  slug: string,
  chapterNum: number,
  pageIndex: number
): string {
  const slugHash = crypto
    .createHash('sha1')
    .update(slug)
    .digest('hex')
    .slice(0, 10);
  if (chapterNum < 0) {
    return `m_${slugHash}_cover`;
  }
  const chPart = String(chapterNum).replace('.', '_');
  return `m_${slugHash}_c${chPart}_p${pageIndex}`.slice(0, 36);
}

export async function uploadImageFromCdnToAppwrite(params: {
  sourceUrl: string;
  fileId: string;
  filename: string;
  cfg: AppwriteServerConfig;
}): Promise<{ fileId: string; publicUrl: string; skippedExisting: boolean }> {
  const { sourceUrl, fileId, filename, cfg } = params;

  if (!isAllowedCdnUrl(sourceUrl)) {
    throw new Error('URL ảnh nguồn không nằm trong danh sách cho phép.');
  }

  // 1. Check if file already exists in Appwrite bucket (uses files.read)
  const checkUrl = `${cfg.endpoint}/storage/buckets/${encodeURIComponent(cfg.bucketId)}/files/${encodeURIComponent(fileId)}`;
  const existingRes = await fetch(checkUrl, {
    method: 'GET',
    headers: {
      'X-Appwrite-Project': cfg.projectId,
      'X-Appwrite-Key': cfg.apiKey,
    },
  });

  if (existingRes.ok) {
    return {
      fileId,
      publicUrl: buildAppwritePublicUrl(cfg.endpoint, cfg.bucketId, fileId, cfg.projectId),
      skippedExisting: true,
    };
  }

  // 2. Download image bytes from zetimage CDN
  const imgRes = await fetch(sourceUrl, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Referer: 'https://www.zettruyen6.com/',
      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    },
    redirect: 'manual',
  });

  if (!imgRes.ok) {
    throw new Error(`Không tải được ảnh gốc (HTTP ${imgRes.status})`);
  }

  const contentType = imgRes.headers.get('content-type') ?? 'image/jpeg';
  if (!contentType.toLowerCase().startsWith('image/')) {
    throw new Error('Tệp tải về từ nguồn không phải hình ảnh.');
  }

  const arrayBuffer = await imgRes.arrayBuffer();
  if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > 12 * 1024 * 1024) {
    throw new Error('Kích thước ảnh không hợp lệ.');
  }

  // 3. Upload to Appwrite Storage bucket (uses files.write)
  const form = new FormData();
  form.append('fileId', fileId);
  form.append(
    'file',
    new Blob([arrayBuffer], { type: contentType }),
    filename
  );

  const uploadUrl = `${cfg.endpoint}/storage/buckets/${encodeURIComponent(cfg.bucketId)}/files`;
  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'X-Appwrite-Project': cfg.projectId,
      'X-Appwrite-Key': cfg.apiKey,
    },
    body: form,
  });

  // 409 means fileId was created concurrently — treat as success
  if (!uploadRes.ok && uploadRes.status !== 409) {
    const errText = await uploadRes.text().catch(() => '');
    throw new Error(`Appwrite upload lỗi (${uploadRes.status}): ${errText.slice(0, 180)}`);
  }

  return {
    fileId,
    publicUrl: buildAppwritePublicUrl(cfg.endpoint, cfg.bucketId, fileId, cfg.projectId),
    skippedExisting: uploadRes.status === 409,
  };
}
