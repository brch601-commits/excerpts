import type { SupabaseClient } from '@supabase/supabase-js';
import { Directory, File, Paths } from 'expo-file-system';

import type { PushRow, ServerRow, SyncFiles, SyncServer } from '@/sync/engine';
import type { SyncScope } from '@/sync/tables';

/** The real server: two RPCs for rows, the `media` bucket for files. */
export function createSupabaseSyncServer(supabase: SupabaseClient): SyncServer {
  return {
    async push(rows: PushRow[], scope: SyncScope) {
      const { data, error } = await supabase.rpc(scope === 'joint' ? 'joint_push' : 'sync_push', { rows });
      if (error) throw new Error(friendlySyncError(error.message));
      const out = (data ?? {}) as { accepted?: number; rejected?: ServerRow[] };
      return { accepted: out.accepted ?? 0, rejected: out.rejected ?? [] };
    },
    async pull(since: string, limit: number, scope: SyncScope) {
      const { data, error } = await supabase.rpc(scope === 'joint' ? 'joint_pull' : 'sync_pull', { since, page_size: limit });
      if (error) throw new Error(friendlySyncError(error.message));
      return (data ?? []) as ServerRow[];
    },
    async uploadMedia(remotePath: string, localRelativePath: string) {
      const file = new File(Paths.document, localRelativePath);
      const bytes = await file.bytes();
      const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const { error } = await supabase.storage.from('media').upload(remotePath, body, { contentType: mimeOf(localRelativePath), upsert: true });
      if (error) throw new Error(friendlySyncError(error.message));
    },
    async downloadMedia(remotePath: string, localRelativePath: string) {
      const { data, error } = await supabase.storage.from('media').createSignedUrl(remotePath, 600);
      if (error || !data?.signedUrl) throw new Error(friendlySyncError(error?.message ?? 'no signed url'));
      const dest = new File(Paths.document, localRelativePath);
      const parent = new Directory(Paths.document, localRelativePath.split('/').slice(0, -1).join('/'));
      try {
        if (!parent.exists) parent.create({ intermediates: true, idempotent: true });
      } catch {
        /* exists */
      }
      try {
        if (dest.exists) dest.delete();
      } catch {
        /* ignore */
      }
      await File.downloadFileAsync(data.signedUrl, dest);
    },
  };
}

export const localFiles: SyncFiles = {
  exists(relativePath: string) {
    try {
      return new File(Paths.document, relativePath).exists;
    } catch {
      return false;
    }
  },
  remove(relativePath: string) {
    const f = new File(Paths.document, relativePath);
    if (f.exists) f.delete();
  },
};

/** A short-lived URL to stream a cloud-only file (e.g. a journal video) from the private bucket. */
export async function signedMediaUrl(supabase: SupabaseClient, remotePath: string, seconds = 3600): Promise<string> {
  const { data, error } = await supabase.storage.from('media').createSignedUrl(remotePath, seconds);
  if (error || !data?.signedUrl) throw new Error(friendlySyncError(error?.message ?? 'no signed url'));
  return data.signedUrl;
}

function mimeOf(path: string): string {
  const ext = (path.split('.').pop() ?? '').toLowerCase();
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'heic') return 'image/heic';
  if (ext === 'm4a') return 'audio/mp4';
  if (ext === 'aac') return 'audio/aac';
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'mp3') return 'audio/mpeg';
  return 'application/octet-stream';
}

function friendlySyncError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('premium') || m.includes('plan')) return 'Cloud sync needs the Plus plan.';
  if (m.includes('jwt') || m.includes('not authenticated')) return 'Signed out on the server. Sign in again to keep syncing.';
  if (m.includes('network') || m.includes('fetch')) return 'No connection.';
  return message;
}
