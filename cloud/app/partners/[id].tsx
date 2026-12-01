import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';

import { ProgressRing } from '@/components/charts/ProgressRing';
import { LevelPicker } from '@/components/partners/LevelPicker';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { Sheet } from '@/components/ui/Sheet';
import { Txt } from '@/components/ui/Typography';
import { Screen } from '@/components/ui/Screen';
import { hapticSuccess, hapticWarning } from '@/services/haptics';
import { completePartnerTask, levelTitle, partnerDay, partnerRange, removePartner, setPartnerLevel, type PartnerDay, type PartnerLevel, type PartnerRangeDay } from '@/services/partners';
import { useAccount } from '@/state/AccountProvider';
import { useTheme } from '@/theme/ThemeProvider';
import type { DateKey } from '@/types';
import { addDays, format12h, formatClock, formatDayLabel, formatDayLong, todayKey } from '@/utils/dates';
import { formatDuration, formatPercent, safePercent } from '@/utils/format';

/**
 * One partner: their day as far as they allow (progress ring → list → tick-off),
 * the level you grant them, the joint list, and the way out.
 */
export default function PartnerScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { partners, refreshPartners } = useAccount();
  const partner = partners.find((p) => p.partner_id === id) ?? null;

  const [day, setDay] = useState<DateKey>(todayKey());
  const [data, setData] = useState<PartnerDay | null>(null);
  const [range, setRange] = useState<PartnerRangeDay[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [levelSheet, setLevelSheet] = useState(false);
  const [ticking, setTicking] = useState<string | null>(null);

  const weekStart = useMemo(() => addDays(todayKey(), -6), []);

  const load = useCallback(async () => {
    if (!partner) return;
    setLoading(true);
    setError(null);
    try {
      const [d, r] = await Promise.all([partnerDay(partner.partner_id, day), partnerRange(partner.partner_id, weekStart, todayKey())]);
      setData(d);
      setRange(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load.');
    } finally {
      setLoading(false);
    }
  }, [partner, day, weekStart]);

  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  const tick = async (uuid: string, completed: boolean, title: string) => {
    if (!partner) return;
    setTicking(uuid);
    try {
      await completePartnerTask(partner.partner_id, uuid, completed);
      if (completed) hapticSuccess();
      setData((prev) => prev && prev.tasks ? { ...prev, done: prev.done + (completed ? 1 : -1), pct: safePercent(prev.done + (completed ? 1 : -1), prev.total), tasks: prev.tasks.map((t) => (t.uuid === uuid ? { ...t, is_completed: completed ? 1 : 0, completed_by: completed ? 'you' : null } : t)) } : prev);
    } catch (e) {
      hapticWarning();
      Alert.alert(`Could not tick "${title}"`, e instanceof Error ? e.message : 'Try again.');
    } finally {
      setTicking(null);
    }
  };

  const changeLevel = async (level: PartnerLevel) => {
    if (!partner) return;
    try {
      await setPartnerLevel(partner.partner_id, level);
      hapticSuccess();
      await refreshPartners();
      setLevelSheet(false);
    } catch (e) {
      Alert.alert('Could not change', e instanceof Error ? e.message : 'Try again.');
    }
  };

  const remove = () => {
    if (!partner) return;
    Alert.alert('Remove partner', `${partner.name} will no longer see anything of yours, and you nothing of theirs. Joint tasks stay on both phones as ordinary tasks.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await removePartner(partner.partner_id);
            await refreshPartners();
            router.back();
          } catch (e) {
            Alert.alert('Could not remove', e instanceof Error ? e.message : 'Try again.');
          }
        },
      },
    ]);
  };

  if (!partner) {
    return (
      <Screen>
        <IconButton icon="arrow-left" onPress={() => router.back()} accessibilityLabel="Back" />
        <EmptyState icon="users" title="Partner not found" body="Pull down on the Partners screen to refresh." />
      </Screen>
    );
  }

  const theyLevel = partner.they_grant;
  const jointAllowed = partner.i_grant >= 4 || partner.they_grant >= 4;
  const pct = data?.pct ?? null;

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <IconButton icon="arrow-left" onPress={() => router.back()} accessibilityLabel="Back" />
        <View style={{ flex: 1 }}>
          <Txt variant="display" numberOfLines={1}>
            {partner.name}
          </Txt>
          <Txt variant="label" tone="secondary">
            {partner.email}
          </Txt>
        </View>
        <IconButton icon="refresh-cw" onPress={() => load()} accessibilityLabel="Refresh" />
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Chip label={`They let you: ${levelTitle(theyLevel)}`} icon="eye" small />
        <Chip label={`You let them: ${levelTitle(partner.i_grant)}`} icon="shield" small onPress={() => setLevelSheet(true)} />
      </View>

      {/* Last seven days */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((d) => {
          const r = range.find((x) => x.day === d);
          const p = r ? safePercent(r.done, r.total) : null;
          const on = d === day;
          return (
            <Pressable key={d} onPress={() => setDay(d)} accessibilityRole="button" style={{ width: 64, alignItems: 'center', gap: 6, paddingVertical: 10, borderRadius: 18, backgroundColor: on ? theme.colors.navPill : theme.colors.surface }}>
              <Txt variant="micro" tone="inherit" style={{ color: on ? theme.colors.navIcon : theme.colors.textTertiary }}>
                {formatDayLabel(d).slice(0, 3).toUpperCase()}
              </Txt>
              <ProgressRing value={p === null ? null : p / 100} size={34} strokeWidth={4} label={p === null ? '–' : `${Math.round(p)}`} labelVariant="micro" color={on ? theme.colors.navActiveBg : theme.colors.accent} trackColor={on ? 'rgba(255,255,255,0.18)' : theme.colors.ringTrack} />
              <Txt variant="caption" tone="inherit" style={{ color: on ? theme.colors.navIcon : theme.colors.textSecondary }}>
                {d.slice(8, 10)}
              </Txt>
            </Pressable>
          );
        })}
      </ScrollView>

      {error ? (
        <Card variant="outline">
          <Txt variant="label" tone="danger">
            {error}
          </Txt>
          <Button label="Try again" size="sm" variant="ghost" onPress={() => load()} style={{ marginTop: 8, alignSelf: 'flex-start' }} />
        </Card>
      ) : null}

      {theyLevel === 0 ? (
        <Card variant="tint">
          <Txt variant="label">{partner.name} has not shared anything with you yet. Ask them to choose a level under Partners → you.</Txt>
        </Card>
      ) : (
        <Card variant="navy">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <ProgressRing value={pct === null ? null : pct / 100} size={72} strokeWidth={7} label={formatPercent(pct)} labelVariant="label" color="#FFFFFF" trackColor="rgba(255,255,255,0.18)" />
            <View style={{ flex: 1 }}>
              <Txt variant="heading" style={{ color: '#FFFFFF' }}>
                {formatDayLong(day)}
              </Txt>
              <Txt variant="caption" style={{ color: 'rgba(255,255,255,0.72)' }}>
                {loading && !data ? 'Loading…' : data ? (data.total === 0 ? 'No shared tasks that day' : `${data.done} of ${data.total} shared task${data.total === 1 ? '' : 's'} done`) : '—'}
              </Txt>
            </View>
          </View>
        </Card>
      )}

      {theyLevel >= 2 && data?.tasks ? (
        <Card>
          <Txt variant="micro" tone="secondary" style={{ marginBottom: 8 }}>
            {theyLevel >= 3 ? 'THEIR TASKS · TAP TO TICK' : 'THEIR TASKS'}
          </Txt>
          {data.tasks.length === 0 ? (
            <Txt variant="label" tone="tertiary">
              Nothing shared for this day.
            </Txt>
          ) : (
            <View style={{ gap: 4 }}>
              {data.tasks.map((t) => {
                const done = t.is_completed === 1;
                return (
                  <Pressable
                    key={t.uuid}
                    disabled={theyLevel < 3 || ticking === t.uuid}
                    onPress={() => tick(t.uuid, !done, t.title)}
                    accessibilityRole={theyLevel >= 3 ? 'checkbox' : 'text'}
                    accessibilityState={{ checked: done }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: theme.colors.border }}
                  >
                    <View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: done ? theme.colors.accent : theme.colors.textTertiary, backgroundColor: done ? theme.colors.accent : 'transparent', alignItems: 'center', justifyContent: 'center', opacity: theyLevel >= 3 ? 1 : 0.6 }}>
                      {done ? <Feather name="check" size={15} color={theme.colors.onAccent} /> : null}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Txt variant="bodyStrong" tone={done ? 'tertiary' : 'primary'} style={done ? { textDecorationLine: 'line-through' } : undefined}>
                        {t.title}
                      </Txt>
                      <Txt variant="caption" tone={t.overtime_seconds > 0 ? 'danger' : 'tertiary'}>
                        {t.planned_start ? `at ${format12h(t.planned_start)} · ` : ''}
                        {t.allocated_seconds > 0 ? `${formatDuration(t.allocated_seconds)} planned` : 'no allocation'}
                        {t.time_spent_seconds > 0 ? ` · ${formatDuration(t.time_spent_seconds)} spent` : ''}
                        {done && t.completed_at ? ` · done ${formatClock(t.completed_at)}` : ''}
                        {t.completed_by ? ` · ticked by ${t.completed_by}` : ''}
                      </Txt>
                    </View>
                    {ticking === t.uuid ? <Feather name="loader" size={16} color={theme.colors.textTertiary} /> : null}
                  </Pressable>
                );
              })}
            </View>
          )}
        </Card>
      ) : theyLevel === 1 ? (
        <Txt variant="caption" tone="tertiary" align="center">
          {partner.name} shares progress only — the task list stays private.
        </Txt>
      ) : null}

      {jointAllowed ? (
        <Card variant="tint" onPress={() => router.push({ pathname: '/partners/joint/[pair]', params: { pair: partner.pair_id, name: partner.name } })}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: theme.colors.surface, alignItems: 'center', justifyContent: 'center' }}>
              <Feather name="git-merge" size={20} color={theme.colors.accentStrong} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">Joint list with {partner.name}</Txt>
              <Txt variant="caption" tone="secondary">
                Tasks either of you adds here appear in both to-do lists.
              </Txt>
            </View>
            <Feather name="chevron-right" size={18} color={theme.colors.textTertiary} />
          </View>
        </Card>
      ) : (
        <Txt variant="caption" tone="tertiary" align="center">
          A joint list opens when either of you grants level 4.
        </Txt>
      )}

      <Button label="Remove partner" icon="user-x" variant="ghost" size="sm" onPress={remove} style={{ alignSelf: 'center' }} />

      <Sheet visible={levelSheet} onClose={() => setLevelSheet(false)} title={`What may ${partner.name} see?`}>
        <LevelPicker value={partner.i_grant} onChange={changeLevel} />
      </Sheet>
    </Screen>
  );
}
