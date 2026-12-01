/** ISO calendar date, local time zone: YYYY-MM-DD */
export type DateKey = string;

export type TimerMode = 'countdown' | 'stopwatch';

export interface UserProfile {
  id: number;
  display_name: string;
  fingerprint_enabled: number; // 0 | 1
  onboarding_completed: number; // 0 | 1
  created_at: string;
}

export interface DailyQuoteHistory {
  date: DateKey;
  quote_id: number;
  displayed_at: string;
}

export interface Quote {
  id: number;
  text: string;
  author: string;
}

export interface Task {
  id: number;
  date: DateKey;
  title: string;
  notes: string | null;
  is_completed: number; // 0 | 1
  completed_at: string | null;
  reminder_at: string | null; // ISO datetime
  notification_id: string | null;
  allocated_seconds: number; // 0 => stopwatch task
  time_spent_seconds: number; // accumulated while paused
  overtime_seconds: number;
  active_timer_mode: TimerMode | null;
  active_timer_started_at: number | null; // epoch ms
  timer_notification_id: string | null;
  is_overtime: number; // 0 | 1
  sort_order: number;
  created_at: string;
  updated_at: string;
  // Cloud edition — accountability partner
  shared_with_partner: number; // 0 | 1: partners with level ≥ 1 may see this task (per their level)
  joint_pair_id: string | null; // set → the task lives in the joint list of that partnership
  completed_by: string | null; // email/name of the partner who ticked it, if not you
  planned_start: string | null; // 'HH:MM' — when you set out to do it (with allocated_seconds: the planned slot)
}

export type TaskSharing = 'private' | 'shared' | 'joint';

export interface TaskTimeLog {
  id: number;
  task_id: number;
  mode: TimerMode;
  allocated_seconds: number;
  duration_seconds: number;
  overtime_seconds: number;
  started_at: string;
  ended_at: string;
}

export interface Folder {
  id: number;
  name: string;
  color: string;
  created_at: string;
}

export type NoteBlockType = 'h1' | 'h2' | 'h3' | 'body' | 'bullet' | 'check';

export interface NoteBlock {
  id: string;
  type: NoteBlockType;
  text: string;
  bold?: boolean;
  italic?: boolean;
  checked?: boolean;
}

export type NoteKind = 'note' | 'checklist';

export interface Note {
  id: number;
  folder_id: number | null;
  kind: NoteKind;
  title: string;
  content_json: string;
  plain_text_preview: string;
  created_at: string;
  updated_at: string;
}

export type MediaType = 'audio' | 'image' | 'video';

export interface NoteAttachment {
  id: number;
  note_id: number;
  type: MediaType;
  local_uri: string; // relative to the app document directory
  duration_seconds: number | null;
  created_at: string;
}

export interface JournalEntry {
  id: number;
  date: DateKey;
  text_content: string;
  created_at: string;
  updated_at: string;
}

export interface JournalMedia {
  id: number;
  journal_entry_id: number;
  type: MediaType;
  local_uri: string;
  duration_seconds: number | null;
  created_at: string;
  uuid?: string | null; // cloud edition: sync identity
}

export interface DailyBudget {
  date: DateKey;
  budget_amount: number;
  currency_code: string;
}

export type ExpenseCategory =
  | 'Food'
  | 'Transport'
  | 'Utilities'
  | 'Personal'
  | 'Health'
  | 'Shopping'
  | 'Other';

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Food',
  'Transport',
  'Utilities',
  'Personal',
  'Health',
  'Shopping',
  'Other',
];

export interface Expense {
  id: number;
  date: DateKey;
  amount: number;
  description: string;
  category: ExpenseCategory;
  created_at: string;
}

export interface DailyGratitude {
  id: number;
  date: DateKey;
  item_1: string;
  item_2: string;
  item_3: string;
  was_successful_day: number; // 0 | 1
  created_at: string;
}

export type ThemePreference = 'system' | 'light' | 'dark';

export interface AppSettings {
  currency_code: string;
  default_daily_budget: number; // 0 => none
  success_threshold: number; // percent, e.g. 70
  success_requires_budget: boolean;
  end_of_day_time: string; // "HH:MM"
  end_of_day_notification_id: string;
  theme: ThemePreference;
  quote_shuffle_queue_json: string;
  quote_queue_index: number;
  eod_prompted_date: DateKey; // last date the wrap-up modal auto-opened
  haptics_enabled: boolean;
  timer_sound_enabled: boolean;
  block_screenshots: boolean;
  backup_email: string;
  premium_until: DateKey; // '' => never activated
  premium_code: string;
  last_backup_at: string; // ISO datetime or ''
  upsell_shown_date: DateKey;
  morning_enabled: boolean;
  morning_time: string; // "HH:MM"
  morning_notification_id: string;
  fortress_enabled: boolean;
  fortress_notification_id: string;
  fortress_notification_month: string; // "YYYY-MM" the scheduled month-end alert is for
  fortress_seen_month: string; // last "YYYY-MM" whose fortress the user has opened
  // Cloud edition
  lock_enabled: boolean; // fingerprint lock on this device
  sync_enabled: boolean;
  sync_on_cellular: boolean;
  account_email: string;
  account_provider: string; // 'google' | 'apple' | 'email' | ''
  premium_checked_at: string; // ISO datetime of the last plan refresh from the server
  keep_videos_local: boolean; // keep a copy of journal videos on this phone after upload
  partner_nudges: boolean; // notify when a partner ticks one of your tasks
  lock_password_set: boolean; // an app password is stored in the secure store (device-only)
  plan_prompt_done: boolean; // the Free / Plus choice was shown after setup (device-only)
}

export interface DayStats {
  date: DateKey;
  total_tasks: number;
  completed_tasks: number;
  completion_pct: number | null; // null when there are no tasks
  allocated_seconds: number;
  time_spent_seconds: number;
  overtime_seconds: number;
  budget_amount: number | null;
  spent_amount: number;
  expense_count: number;
}
