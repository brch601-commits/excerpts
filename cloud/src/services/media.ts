import { Directory, File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';

import { allReferencedMediaPaths } from '@/db/repositories/notes';
import { uid } from '@/utils/ids';

/**
 * All photos and voice recordings live under <app document directory>/media.
 * The database stores paths *relative* to that directory because the absolute
 * container path changes between installs on iOS. Nothing is ever written to
 * shared / external storage.
 */

const MEDIA_ROOT = 'media';
const AUDIO_DIR = `${MEDIA_ROOT}/audio`;
const IMAGE_DIR = `${MEDIA_ROOT}/images`;
const VIDEO_DIR = `${MEDIA_ROOT}/video`;

function ensureDir(relative: string): Directory {
  const dir = new Directory(Paths.document, relative);
  try {
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  } catch {
    /* already exists */
  }
  return dir;
}

export function ensureMediaDirectories(): void {
  ensureDir(MEDIA_ROOT);
  ensureDir(AUDIO_DIR);
  ensureDir(IMAGE_DIR);
  ensureDir(VIDEO_DIR);
}

/** Absolute file:// URI for a stored relative path. */
export function resolveMediaUri(relativePath: string): string {
  return new File(Paths.document, relativePath).uri;
}

export function mediaFileExists(relativePath: string): boolean {
  try {
    return new File(Paths.document, relativePath).exists;
  } catch {
    return false;
  }
}

function extensionOf(uri: string, fallback: string): string {
  const clean = uri.split('?')[0];
  const match = /\.([a-zA-Z0-9]{2,5})$/.exec(clean);
  return match ? `.${match[1].toLowerCase()}` : fallback;
}

/** Copies a picked/captured image into private storage. Returns the relative path. */
export async function importImage(sourceUri: string): Promise<string> {
  ensureMediaDirectories();
  const ext = extensionOf(sourceUri, '.jpg');
  const relative = `${IMAGE_DIR}/${uid('img-')}${ext}`;
  const source = new File(sourceUri);
  const destination = new File(Paths.document, relative);
  await source.copy(destination);
  return relative;
}

/**
 * Moves a recorded / picked video into private storage. It is held there only
 * until the cloud has it (see the sync engine), unless "keep videos on this
 * phone" is on.
 */
export async function importVideo(sourceUri: string): Promise<string> {
  ensureMediaDirectories();
  const ext = extensionOf(sourceUri, '.mp4');
  const relative = `${VIDEO_DIR}/${uid('vid-')}${ext}`;
  const source = new File(sourceUri);
  const destination = new File(Paths.document, relative);
  try {
    await source.move(destination);
  } catch {
    await source.copy(destination);
  }
  return relative;
}

/** Moves a finished recording (expo-audio writes to cache) into private storage. */
export async function importRecording(sourceUri: string): Promise<string> {
  ensureMediaDirectories();
  const ext = extensionOf(sourceUri, '.m4a');
  const relative = `${AUDIO_DIR}/${uid('rec-')}${ext}`;
  const source = new File(sourceUri);
  const destination = new File(Paths.document, relative);
  try {
    await source.move(destination);
  } catch {
    await source.copy(destination);
    try {
      source.delete();
    } catch {
      /* cache file will be reclaimed by the OS */
    }
  }
  return relative;
}

export function deleteMediaFile(relativePath: string): void {
  try {
    const file = new File(Paths.document, relativePath);
    if (file.exists) file.delete();
  } catch {
    /* best effort */
  }
}

export function deleteMediaFiles(relativePaths: string[]): void {
  relativePaths.forEach(deleteMediaFile);
}

/**
 * Removes any file under media/ that no row references any more. Runs after
 * unlock so a crash between "delete row" and "delete file" never leaks space.
 */
export async function cleanupOrphanedMedia(db: SQLiteDatabase): Promise<number> {
  ensureMediaDirectories();
  const referenced = await allReferencedMediaPaths(db);
  let removed = 0;
  for (const relativeDir of [AUDIO_DIR, IMAGE_DIR]) {
    let entries: (File | Directory)[] = [];
    try {
      entries = new Directory(Paths.document, relativeDir).list();
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!(entry instanceof File)) continue;
      const relative = `${relativeDir}/${entry.name}`;
      if (referenced.has(relative)) continue;
      try {
        entry.delete();
        removed += 1;
      } catch {
        /* skip */
      }
    }
  }
  return removed;
}

export function mediaSizeBytes(): number {
  try {
    const dir = new Directory(Paths.document, MEDIA_ROOT);
    return dir.exists ? dir.size ?? 0 : 0;
  } catch {
    return 0;
  }
}
