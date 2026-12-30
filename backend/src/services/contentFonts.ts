import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Database as BetterDatabase } from 'better-sqlite3';
import type { AppPaths } from '../config/paths.js';
import { HttpError } from '../middleware/errorHandler.js';
import { fontSlug, parseContentFontFamily } from './contentPanelTypes.js';

export interface ContentFontDto {
  family: string;
  slug: string;
  css_url: string;
}

interface ContentFontRow {
  id: number;
  family: string;
  slug: string;
  created_at: string;
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

export function ensureContentFontsSchema(db: BetterDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS content_fonts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      family TEXT NOT NULL UNIQUE COLLATE NOCASE,
      slug TEXT NOT NULL UNIQUE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

function rowToDto(row: ContentFontRow): ContentFontDto {
  return {
    family: row.family,
    slug: row.slug,
    css_url: `/api/content-fonts/${row.slug}/font.css`,
  };
}

export function listContentFonts(db: BetterDatabase): ContentFontDto[] {
  const rows = db
    .prepare('SELECT id, family, slug, created_at FROM content_fonts ORDER BY family COLLATE NOCASE ASC')
    .all() as ContentFontRow[];
  return rows.map(rowToDto);
}

export function getContentFontByFamily(
  db: BetterDatabase,
  family: string,
): ContentFontDto | null {
  const row = db
    .prepare('SELECT id, family, slug, created_at FROM content_fonts WHERE family = ? COLLATE NOCASE')
    .get(family) as ContentFontRow | undefined;
  return row ? rowToDto(row) : null;
}

export function getContentFontBySlug(db: BetterDatabase, slug: string): ContentFontRow | null {
  return (
    (db
      .prepare('SELECT id, family, slug, created_at FROM content_fonts WHERE slug = ?')
      .get(slug) as ContentFontRow | undefined) ?? null
  );
}

export function getContentFontFile(
  db: BetterDatabase,
  paths: AppPaths,
  slug: string,
  filename: string,
): string | null {
  if (filename !== 'font.css' && !/^f[0-9]+\.woff2$/.test(filename)) return null;
  const row = getContentFontBySlug(db, slug);
  if (!row) return null;
  const file = join(paths.mediaContentFonts, row.slug, filename);
  return existsSync(file) ? file : null;
}

async function fetchGoogleFontCss(family: string): Promise<string> {
  const encoded = encodeURIComponent(family).replace(/%20/g, '+');
  const variants = [
    `https://fonts.googleapis.com/css2?family=${encoded}:ital,wght@0,400;0,700;1,400;1,700&display=swap`,
    `https://fonts.googleapis.com/css2?family=${encoded}&display=swap`,
  ];
  for (const url of variants) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return await res.text();
      if (res.status === 404 || res.status === 400) continue;
    } catch {
      throw new HttpError(
        502,
        `Could not reach Google Fonts to load "${family}". Check the internet connection or the font name.`,
        'content_font_fetch_failed',
      );
    }
  }
  throw new HttpError(
    400,
    `Font "${family}" was not found on Google Fonts. Check the family name.`,
    'content_font_not_found',
  );
}

function subsetBlocks(css: string): Array<{ subset: string; block: string }> {
  const blocks: Array<{ subset: string; block: string }> = [];
  const regex = /\/\*\s*([a-z0-9-]+)\s*\*\/\s*(@font-face\s*\{[^}]*\})/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(css)) !== null) {
    blocks.push({ subset: (match[1] ?? 'all').toLowerCase(), block: match[2] ?? '' });
    if (!match[2]) blocks.pop();
  }
  if (blocks.length === 0) {
    const plain = css.match(/@font-face\s*\{[^}]*\}/gi) ?? [];
    for (const block of plain) blocks.push({ subset: 'all', block });
  }
  return blocks;
}

/**
 * Downloads a Google Fonts family once and stores the Latin/Latin-ext WOFF2
 * files locally. Both editor and OBS overlay then read it from this app.
 */
export async function ensureContentFont(
  db: BetterDatabase,
  paths: AppPaths,
  rawFamily: unknown,
): Promise<ContentFontDto> {
  const family = parseContentFontFamily(rawFamily);
  const existing = getContentFontByFamily(db, family);
  if (existing) return existing;

  const css = await fetchGoogleFontCss(family);
  const allBlocks = subsetBlocks(css);
  const preferred = allBlocks.filter(
    (entry) => entry.subset === 'latin' || entry.subset === 'latin-ext' || entry.subset === 'all',
  );
  const blocks = preferred.length > 0 ? preferred : allBlocks;
  if (blocks.length === 0) {
    throw new HttpError(
      400,
      `Font "${family}" did not return usable font files from Google Fonts.`,
      'content_font_empty',
    );
  }

  const slug = fontSlug(family) || 'font';
  const dir = join(paths.mediaContentFonts, slug);
  const files: Array<{ name: string; data: Buffer }> = [];
  const cssParts: string[] = [];
  const seenUrls = new Map<string, string>();

  try {
    for (const entry of blocks) {
      const urlMatch = entry.block.match(/url\((https:\/\/[^)]+)\)/i);
      if (!urlMatch) continue;
      const remoteUrl = urlMatch[1] ?? '';
      let filename = seenUrls.get(remoteUrl);
      if (!filename) {
        filename = `f${seenUrls.size + 1}.woff2`;
        seenUrls.set(remoteUrl, filename);
        const res = await fetch(remoteUrl, {
          headers: { 'User-Agent': UA },
          signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) {
          throw new Error(`font file request failed with ${res.status}`);
        }
        files.push({ name: filename, data: Buffer.from(await res.arrayBuffer()) });
      }
      cssParts.push(
        entry.block
          .replace(urlMatch[0], `url(${filename})`)
          .replace(/font-display:\s*swap/gi, 'font-display: block'),
      );
    }
    if (files.length === 0) throw new Error('no font files downloaded');
  } catch {
    throw new HttpError(
      502,
      `Could not download the font files for "${family}" from Google Fonts.`,
      'content_font_download_failed',
    );
  }

  try {
    mkdirSync(dir, { recursive: true });
    for (const file of files) writeFileSync(join(dir, file.name), file.data);
    writeFileSync(join(dir, 'font.css'), cssParts.join('\n\n'));
  } catch {
    rmSync(dir, { recursive: true, force: true });
    throw new HttpError(500, 'Could not save the font files.', 'content_font_save_failed');
  }

  try {
    db.prepare('INSERT INTO content_fonts(family, slug) VALUES (?, ?)').run(family, slug);
  } catch {
    // Another request may have cached the same family first.
    const raced = getContentFontByFamily(db, family);
    if (raced) return raced;
    throw new HttpError(500, 'Could not register the font.', 'content_font_save_failed');
  }
  const created = getContentFontByFamily(db, family);
  if (!created) {
    throw new HttpError(500, 'Could not register the font.', 'content_font_save_failed');
  }
  return created;
}

export function readContentFontCss(paths: AppPaths, slug: string): string | null {
  const file = join(paths.mediaContentFonts, slug, 'font.css');
  if (!existsSync(file)) return null;
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}
