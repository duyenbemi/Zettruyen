#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const UPSTREAM_ORIGIN = 'https://www.zettruyen6.com';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const CDN_HOST_REGEX = /^cdn\d*\.zetimage\.com$/i;
const MANIFEST_PATH = path.resolve(process.cwd(), 'lib/appwrite-manifest.json');

// Load .env only for keys not already present in process.env
async function loadDotEnvIfNeeded() {
  try {
    const raw = await fs.readFile(path.resolve(process.cwd(), '.env'), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {
    // ignore missing .env
  }
}

function isAllowedCdnUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && CDN_HOST_REGEX.test(parsed.hostname);
  } catch {
    return false;
  }
}

function makeDeterministicFileId(slug, chapterNum, pageIndex) {
  const slugHash = crypto.createHash('sha1').update(slug).digest('hex').slice(0, 10);
  if (chapterNum < 0) return `m_${slugHash}_cover`;
  const chPart = String(chapterNum).replace('.', '_');
  return `m_${slugHash}_c${chPart}_p${pageIndex}`.slice(0, 36);
}

function extractPageSortKey(url) {
  const match = url.match(/\/(\d+)(?:_[a-zA-Z0-9]+)?\.(?:jpg|jpeg|png|webp)(?:\?|$)/i);
  return match?.[1] ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

function extractChapterImages(html, slug) {
  const escapedSlug = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `https?:\\/\\/cdn\\d*\\.zetimage\\.com\\/${escapedSlug}\\/[^"'\\s<>\\\\]+\\.(?:jpg|jpeg|png|webp)(?:\\?[^"'\\s<>\\\\]*)?`,
    'gi'
  );
  const matches = html.match(pattern) ?? [];
  const unique = [];
  const seen = new Set();
  for (const raw of matches) {
    const clean = raw.replace(/&amp;/g, '&').trim();
    if (clean.includes('/thumb/') || !isAllowedCdnUrl(clean)) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      unique.push(clean);
    }
  }
  const withKeys = unique.map((url, order) => ({
    url,
    key: extractPageSortKey(url),
    order,
  }));
  if (withKeys.every((i) => i.key !== Number.MAX_SAFE_INTEGER)) {
    withKeys.sort((a, b) => a.key - b.key || a.order - b.order);
  }
  return withKeys.map((i) => i.url);
}

async function fetchAllChapters(slug) {
  const fetchPage = async (page) => {
    const res = await fetch(
      `${UPSTREAM_ORIGIN}/api/comics/${encodeURIComponent(slug)}/chapters?page=${page}&per_page=100`,
      { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } }
    );
    if (!res.ok) throw new Error(`Chapters API HTTP ${res.status}`);
    return res.json();
  };
  const first = await fetchPage(1);
  const all = [...(first.data?.chapters ?? [])];
  const lastPage = Math.min(Number(first.data?.last_page ?? 1), 25);
  if (lastPage > 1) {
    const rest = await Promise.all(
      Array.from({ length: lastPage - 1 }, (_, i) => fetchPage(i + 2))
    );
    for (const p of rest) {
      if (p.data?.chapters) all.push(...p.data.chapters);
    }
  }
  const byNum = new Map();
  for (const ch of all) {
    const num = Number(ch.chapter_num);
    if (!Number.isFinite(num) || byNum.has(num)) continue;
    byNum.set(num, {
      chapterNum: num,
      chapterSlug: String(ch.chapter_slug || `chuong-${num}`),
    });
  }
  return Array.from(byNum.values()).sort((a, b) => a.chapterNum - b.chapterNum);
}

async function fetchChapterImageUrls(slug, chapter) {
  const candidates = Array.from(
    new Set([`chuong-${chapter.chapterNum}`, chapter.chapterSlug, `chapter-${chapter.chapterNum}`])
  );
  for (const cand of candidates) {
    const res = await fetch(
      `${UPSTREAM_ORIGIN}/truyen-tranh/${encodeURIComponent(slug)}/${encodeURIComponent(cand)}`,
      {
        headers: {
          'User-Agent': USER_AGENT,
          Referer: `${UPSTREAM_ORIGIN}/truyen-tranh/${encodeURIComponent(slug)}`,
        },
      }
    );
    if (!res.ok) continue;
    const html = await res.text();
    const imgs = extractChapterImages(html, slug);
    if (imgs.length > 0) return imgs;
  }
  return [];
}

async function uploadImage({ sourceUrl, fileId, filename, cfg }) {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const imgRes = await fetch(sourceUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          Referer: `${UPSTREAM_ORIGIN}/`,
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        },
        redirect: 'manual',
      });
      if (!imgRes.ok) {
        throw new Error(`Fetch image ${sourceUrl} -> HTTP ${imgRes.status}`);
      }
      const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
      const buf = await imgRes.arrayBuffer();

      const form = new FormData();
      form.append('fileId', fileId);
      form.append('file', new Blob([buf], { type: contentType }), filename);

      const upRes = await fetch(
        `${cfg.endpoint}/storage/buckets/${encodeURIComponent(cfg.bucketId)}/files`,
        {
          method: 'POST',
          headers: {
            'X-Appwrite-Project': cfg.projectId,
            'X-Appwrite-Key': cfg.apiKey,
          },
          body: form,
        }
      );
      if (upRes.status === 409) {
        return { fileId, skipped: true };
      }
      if (!upRes.ok) {
        const txt = await upRes.text().catch(() => '');
        const err = new Error(
          `Upload ${fileId} -> HTTP ${upRes.status}: ${txt.slice(0, 160)}`
        );
        if (upRes.status === 429 || upRes.status >= 500) {
          throw err;
        }
        throw Object.assign(err, { fatal: true });
      }
      return { fileId, skipped: false };
    } catch (err) {
      if ((err && err.fatal) || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }
  return { fileId, skipped: false };
}

async function mapConcurrent(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return out;
}

async function readManifest(cfg) {
  try {
    const txt = await fs.readFile(MANIFEST_PATH, 'utf8');
    return JSON.parse(txt);
  } catch {
    return {
      endpoint: cfg.endpoint,
      bucketId: cfg.bucketId,
      projectId: cfg.projectId,
      updatedAt: new Date().toISOString(),
      mangas: {},
    };
  }
}

async function writeManifest(manifest) {
  manifest.updatedAt = new Date().toISOString();
  await fs.writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}

async function main() {
  await loadDotEnvIfNeeded();

  const slug = process.argv[2] || 'thien-dao-do-thu-quan';
  const fromCh = Number(process.argv[3] || 1);
  const toCh = Number(process.argv[4] || 10);
  const concurrency = Math.max(1, Math.min(10, Number(process.argv[5] || 6)));

  let projectId = (process.env.APPWRITE_PROJECT_ID || '').trim();
  let endpoint = (process.env.APPWRITE_ENDPOINT || '').trim();
  let bucketId = (process.env.APPWRITE_BUCKET_ID || '6b0bf31c0006d51df023').trim();

  if (!projectId || !endpoint) {
    try {
      const statusRes = await fetch('http://127.0.0.1:3000/api/storage/status');
      if (statusRes.ok) {
        const statusJson = await statusRes.json();
        if (!projectId && statusJson.projectId) {
          projectId = String(statusJson.projectId).trim();
        }
        if (!endpoint && statusJson.endpoint) {
          endpoint = String(statusJson.endpoint).trim();
        }
        if (statusJson.bucketId) {
          bucketId = String(statusJson.bucketId).trim();
        }
      }
    } catch {
      // ignore if dev server is not running
    }
  }

  const cfg = {
    apiKey: (process.env.APP_WRITE_API_KEY || '').trim(),
    projectId,
    endpoint: (endpoint || 'https://cloud.appwrite.io/v1').replace(/\/+$/, ''),
    bucketId,
  };

  if (!cfg.apiKey || !cfg.projectId) {
    console.error('Missing APP_WRITE_API_KEY or APPWRITE_PROJECT_ID');
    process.exit(1);
  }

  const manifest = await readManifest(cfg);
  manifest.endpoint = cfg.endpoint;
  manifest.bucketId = cfg.bucketId;
  manifest.projectId = cfg.projectId;
  if (!manifest.mangas[slug]) {
    manifest.mangas[slug] = { coverFileId: '', chapters: {} };
  }

  // 1. Sync cover if needed
  if (!manifest.mangas[slug].coverFileId) {
    const coverUrl = `https://cdn3.zetimage.com/thumb/${slug}.jpg`;
    const coverId = makeDeterministicFileId(slug, -1, 0);
    const res = await uploadImage({
      sourceUrl: coverUrl,
      fileId: coverId,
      filename: `${slug}-cover.jpg`,
      cfg,
    });
    manifest.mangas[slug].coverFileId = res.fileId;
    await writeManifest(manifest);
    console.log(`Cover synced: ${res.fileId} (skipped=${res.skipped})`);
  }

  // 2. Fetch all chapters and filter range
  const allChapters = await fetchAllChapters(slug);
  const targets = allChapters.filter(
    (c) => c.chapterNum >= fromCh && c.chapterNum <= toCh
  );
  console.log(
    `Target range ${fromCh}-${toCh}: ${targets.length} chapters (total manga chapters: ${allChapters.length})`
  );

  let totalUploaded = 0;
  let totalSkipped = 0;
  let totalErrors = 0;

  for (let idx = 0; idx < targets.length; idx++) {
    const ch = targets[idx];
    const chKey = String(ch.chapterNum);
    if (
      Array.isArray(manifest.mangas[slug].chapters[chKey]) &&
      manifest.mangas[slug].chapters[chKey].length > 0
    ) {
      continue;
    }

    try {
      const urls = await fetchChapterImageUrls(slug, ch);
      if (urls.length === 0) {
        console.log(`[${idx + 1}/${targets.length}] Ch ${ch.chapterNum}: 0 images`);
        continue;
      }

      const results = await mapConcurrent(urls, concurrency, async (url, pIdx) => {
        const fileId = makeDeterministicFileId(slug, ch.chapterNum, pIdx);
        return uploadImage({
          sourceUrl: url,
          fileId,
          filename: `${slug}-c${ch.chapterNum}-p${pIdx}.jpg`,
          cfg,
        });
      });

      const uploaded = results.filter((r) => !r.skipped).length;
      const skipped = results.length - uploaded;
      totalUploaded += uploaded;
      totalSkipped += skipped;

      manifest.mangas[slug].chapters[chKey] = results.map((r) => r.fileId);
      await writeManifest(manifest);
      console.log(
        `[${idx + 1}/${targets.length}] Ch ${ch.chapterNum}: ${results.length} imgs (new=${uploaded}, exist=${skipped})`
      );
    } catch (err) {
      totalErrors += 1;
      console.error(
        `[${idx + 1}/${targets.length}] Ch ${ch.chapterNum} ERROR:`,
        err instanceof Error ? err.message : String(err)
      );
      // Stop early on quota/storage full errors (402 / 403 / 413 / 429)
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('HTTP 402') || msg.includes('storage_invalid_file_size') || msg.includes('limit')) {
        console.error('Stopping early due to storage limit or quota error.');
        break;
      }
    }
  }

  const syncedChaptersCount = Object.keys(manifest.mangas[slug].chapters).length;
  console.log(
    `DONE: syncedChapters=${syncedChaptersCount}, uploaded=${totalUploaded}, skipped=${totalSkipped}, errors=${totalErrors}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
