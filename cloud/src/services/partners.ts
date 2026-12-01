import * as Linking from 'expo-linking';

import { getSupabase } from '@/services/supabase';
import type { DateKey } from '@/types';

/**
 * Accountability partners (Plus). Everything here talks to the server: a
 * partner's day is their synced data, so it needs a connection; the screens
 * keep the last answer on screen when the network drops.
 */

export type PartnerLevel = 1 | 2 | 3 | 4;

/**
 * Levels 1–2 make someone an accountability partner (they watch); levels
 * 3–4 make them a helpmate (they can act: tick things off, share a joint list).
 */
export const LEVELS: { level: PartnerLevel; title: string; role: 'Accountability partner' | 'Helpmate'; detail: string }[] = [
  { level: 1, title: 'Progress only', role: 'Accountability partner', detail: 'They see the percentage of your shared tasks done each day — never the tasks themselves.' },
  { level: 2, title: 'See the list', role: 'Accountability partner', detail: 'They see which tasks you shared, when each was planned and done, but cannot change anything.' },
  { level: 3, title: 'See and tick off', role: 'Helpmate', detail: 'They can also mark your shared tasks as done for you (you see who ticked it).' },
  { level: 4, title: 'Joint list', role: 'Helpmate', detail: 'All of the above, plus a joint list: tasks either of you adds there appear in both to-do lists.' },
];

export function roleForLevel(level: number): string {
  return LEVELS.find((l) => l.level === level)?.role ?? 'No access';
}

export interface Partner {
  partner_id: string;
  pair_id: string;
  name: string;
  email: string;
  i_grant: PartnerLevel;
  they_grant: PartnerLevel | 0;
  since: string;
}

export interface PartnerInvite {
  code: string;
  level: PartnerLevel;
  from_name: string;
  from_email: string;
  created_at: string;
}

export interface PartnerDayTask {
  uuid: string;
  title: string;
  is_completed: number;
  completed_at: string | null;
  completed_by: string | null;
  allocated_seconds: number;
  time_spent_seconds: number;
  overtime_seconds: number;
  reminder_at: string | null;
  planned_start?: string | null; // 'HH:MM' (servers before 1.2.0 omit it)
  sort_order: number;
}

export interface PartnerDay {
  level: PartnerLevel;
  day: DateKey;
  total: number;
  done: number;
  pct: number | null;
  tasks: PartnerDayTask[] | null;
  name: string;
}

export interface PartnerRangeDay {
  day: DateKey;
  total: number;
  done: number;
}

export class PartnerError extends Error {}

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (error) throw new PartnerError(friendly(error.message));
  return data as T;
}

function friendly(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('network') || m.includes('fetch')) return 'No connection. Partner views need the internet.';
  if (m.includes('plus plan') || m.includes('premium')) return 'Accountability partners are part of the Plus plan.';
  return message.replace(/^.*?exception:\s*/i, '');
}

export const CODE_RE = /^[A-Z2-9]{8}$/;

export function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

/** The link a QR code carries; the app opens it straight into "accept invite". */
export function inviteLink(code: string): string {
  return Linking.createURL('partner/join', { queryParams: { code } });
}

export function codeFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = Linking.parse(url);
    if ((parsed.path ?? '').replace(/^\/+/, '') !== 'partner/join') return null;
    const code = parsed.queryParams?.code;
    const value = Array.isArray(code) ? code[0] : code;
    return value ? normalizeCode(String(value)) : null;
  } catch {
    return null;
  }
}

export async function listPartners(): Promise<Partner[]> {
  return (await rpc<Partner[] | null>('partner_list')) ?? [];
}

export async function myInvites(): Promise<PartnerInvite[]> {
  return (await rpc<PartnerInvite[] | null>('partner_my_invites')) ?? [];
}

export async function createInvite(email: string | null, level: PartnerLevel): Promise<{ code: string; invitee_known: boolean; invitee_email: string | null }> {
  return rpc('partner_create_invite', { email_to: email, grant_level: level });
}

export async function acceptInvite(code: string, level: PartnerLevel): Promise<{ pair_id: string; partner_id: string; partner_name: string }> {
  return rpc('partner_accept_invite', { invite_code: normalizeCode(code), grant_level: level });
}

export async function setPartnerLevel(partnerId: string, level: PartnerLevel): Promise<void> {
  await rpc('partner_set_level', { partner: partnerId, grant_level: level });
}

export async function removePartner(partnerId: string): Promise<void> {
  await rpc('partner_remove', { partner: partnerId });
}

export async function partnerDay(partnerId: string, day: DateKey): Promise<PartnerDay> {
  const d = await rpc<PartnerDay>('partner_day', { owner: partnerId, day });
  return { ...d, tasks: d.tasks ?? null };
}

export async function partnerRange(partnerId: string, from: DateKey, to: DateKey): Promise<PartnerRangeDay[]> {
  return (await rpc<PartnerRangeDay[] | null>('partner_range', { owner: partnerId, from_day: from, to_day: to })) ?? [];
}

export async function completePartnerTask(partnerId: string, taskUuid: string, completed: boolean): Promise<void> {
  await rpc('partner_complete_task', { owner: partnerId, task_uuid: taskUuid, completed });
}

export function levelTitle(level: number): string {
  return LEVELS.find((l) => l.level === level)?.title ?? 'No access';
}
