import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { View } from 'react-native';

import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { Screen } from '@/components/ui/Screen';
import { Txt } from '@/components/ui/Typography';
import { levelTitle, myInvites, type PartnerInvite } from '@/services/partners';
import { useAccount } from '@/state/AccountProvider';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Your accountability partners. Each card shows what they let you see and
 * what you let them see; invites addressed to your email wait at the top.
 */
export default function PartnersScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { isPremium, partners, refreshPartners, user } = useAccount();
  const [invites, setInvites] = useState<PartnerInvite[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isPremium) return;
    setLoading(true);
    setError(null);
    try {
      await refreshPartners();
      setInvites(await myInvites());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load partners.');
    } finally {
      setLoading(false);
    }
  }, [isPremium, refreshPartners]);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => undefined);
    }, [load]),
  );

  const accept = (invite: PartnerInvite) => {
    router.push({ pathname: '/partners/invite', params: { code: invite.code, from: invite.from_name } });
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <IconButton icon="arrow-left" onPress={() => router.back()} accessibilityLabel="Back" />
        <View style={{ flex: 1 }}>
          <Txt variant="display">Partners</Txt>
          <Txt variant="label" tone="secondary">
            Someone who sees how your day went — as much or as little as you choose.
          </Txt>
        </View>
        {isPremium ? <IconButton icon="refresh-cw" onPress={() => load()} accessibilityLabel="Refresh" /> : null}
      </View>

      {!isPremium ? (
        <Card variant="tint">
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: theme.colors.surface, alignItems: 'center', justifyContent: 'center' }}>
              <Feather name="users" size={20} color={theme.colors.accentStrong} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Txt variant="bodyStrong">Partners and helpmates are part of Plus</Txt>
              <Txt variant="label" tone="secondary">
                Add someone by email or QR code. As an accountability partner they see your daily progress or your task list; as a helpmate they can tick things off for you and share a joint list that lands in both your to-do lists.
              </Txt>
            </View>
          </View>
          <Button label="See plans" icon="cloud" size="sm" onPress={() => router.push('/pricing')} style={{ marginTop: 12, alignSelf: 'flex-start' }} />
        </Card>
      ) : null}

      {isPremium ? <Button label="Add a partner or helpmate" icon="user-plus" size="lg" fullWidth onPress={() => router.push('/partners/invite')} /> : null}

      {error ? (
        <Card variant="outline">
          <Txt variant="label" tone="danger">
            {error}
          </Txt>
          <Button label="Try again" size="sm" variant="ghost" onPress={() => load()} style={{ marginTop: 8, alignSelf: 'flex-start' }} />
        </Card>
      ) : null}

      {invites.length > 0 ? (
        <View style={{ gap: 10 }}>
          <Txt variant="micro" tone="tertiary">
            INVITES FOR YOU
          </Txt>
          {invites.map((inv) => (
            <Card key={inv.code} variant="tint">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: theme.colors.surface, alignItems: 'center', justifyContent: 'center' }}>
                  <Feather name="mail" size={18} color={theme.colors.accentStrong} />
                </View>
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong">{inv.from_name}</Txt>
                  <Txt variant="caption" tone="secondary">
                    {inv.from_email} · lets you: {levelTitle(inv.level)}
                  </Txt>
                </View>
                <Button label="Accept" size="sm" onPress={() => accept(inv)} />
              </View>
            </Card>
          ))}
        </View>
      ) : null}

      {isPremium && partners.length === 0 && !loading ? (
        <EmptyState icon="users" title="No partners yet" body="Invite someone by email, or show them your QR code. You decide what they can see of your day." />
      ) : null}

      <View style={{ gap: 10 }}>
        {partners.map((p) => (
          <Card key={p.partner_id} onPress={() => router.push({ pathname: '/partners/[id]', params: { id: p.partner_id } })}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: theme.colors.navPill, alignItems: 'center', justifyContent: 'center' }}>
                <Txt variant="label" tone="inherit" style={{ color: theme.colors.navIcon }}>
                  {p.name.slice(0, 1).toUpperCase()}
                </Txt>
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">{p.name}</Txt>
                <Txt variant="caption" tone="tertiary">
                  {p.email}
                </Txt>
              </View>
              <Feather name="chevron-right" size={18} color={theme.colors.textTertiary} />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
              <Chip label={`They let you: ${levelTitle(p.they_grant)}`} icon="eye" small />
              <Chip label={`You let them: ${levelTitle(p.i_grant)}`} icon="shield" small />
            </View>
          </Card>
        ))}
      </View>

      {user ? (
        <Txt variant="caption" tone="tertiary" align="center">
          Partners see only tasks you tick "Share with partner". Joint tasks are visible to both of you.
        </Txt>
      ) : null}
    </Screen>
  );
}
