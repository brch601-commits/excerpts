import { Feather } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Alert, Modal, Pressable, Share, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { LevelPicker } from '@/components/partners/LevelPicker';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Segmented } from '@/components/ui/Chip';
import { Screen } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { Txt } from '@/components/ui/Typography';
import { hapticSuccess, hapticWarning } from '@/services/haptics';
import { acceptInvite, CODE_RE, codeFromUrl, createInvite, inviteLink, normalizeCode, type PartnerLevel } from '@/services/partners';
import { resumeLock, suspendLock } from '@/state/lockSuspension';
import { useAccount } from '@/state/AccountProvider';
import { useTheme } from '@/theme/ThemeProvider';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Two ways to pair up:
 *  - Invite: enter their email (they see it in their app) and/or show the code / QR.
 *  - Join: type a code, or scan the other person's QR.
 * In both cases you choose what the other person may see of *your* tasks.
 */
export default function InvitePartnerScreen() {
  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string; from?: string; mode?: string }>();
  const { refreshPartners, isPremium } = useAccount();

  const [mode, setMode] = useState<'invite' | 'join'>(params.code || params.mode === 'join' ? 'join' : 'invite');
  const [email, setEmail] = useState('');
  const [grant, setGrant] = useState<PartnerLevel>(2);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{ code: string; invitee_known: boolean; invitee_email: string | null } | null>(null);
  const [copied, setCopied] = useState(false);

  const [code, setCode] = useState(params.code ? normalizeCode(String(params.code)) : '');
  const [joinGrant, setJoinGrant] = useState<PartnerLevel>(2);
  const [joining, setJoining] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (params.code) {
      setMode('join');
      setCode(normalizeCode(String(params.code)));
    }
  }, [params.code]);

  const makeInvite = async () => {
    setError(null);
    const addr = email.trim();
    if (addr && !EMAIL_RE.test(addr)) {
      setError('That does not look like an email address. Leave it empty to share a code instead.');
      return;
    }
    setCreating(true);
    try {
      const res = await createInvite(addr || null, grant);
      hapticSuccess();
      setCreated(res);
    } catch (e) {
      hapticWarning();
      setError(e instanceof Error ? e.message : 'Could not create the invite.');
    } finally {
      setCreating(false);
    }
  };

  const shareInvite = async () => {
    if (!created) return;
    suspendLock(60_000);
    try {
      await Share.share({
        message: `Be my accountability partner on Excerpts. Open the app → Partners → Join, and enter ${pretty(created.code)} — or tap: ${inviteLink(created.code)}`,
      });
    } catch {
      /* cancelled */
    } finally {
      resumeLock();
    }
  };

  const copyCode = async () => {
    if (!created) return;
    await Clipboard.setStringAsync(pretty(created.code));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const join = async () => {
    setError(null);
    const normalized = normalizeCode(code);
    if (!CODE_RE.test(normalized)) {
      setError('Codes are 8 letters and numbers, like ABCD-EFGH.');
      return;
    }
    setJoining(true);
    try {
      const res = await acceptInvite(normalized, joinGrant);
      hapticSuccess();
      await refreshPartners();
      Alert.alert('You are partners', `${res.partner_name} and you are now accountability partners.`);
      router.replace({ pathname: '/partners/[id]', params: { id: res.partner_id } });
    } catch (e) {
      hapticWarning();
      setError(e instanceof Error ? e.message : 'Could not join.');
    } finally {
      setJoining(false);
    }
  };

  return (
    <Screen keyboard>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <IconButton icon="arrow-left" onPress={() => router.back()} accessibilityLabel="Back" />
        <View style={{ flex: 1 }}>
          <Txt variant="display">Add a partner</Txt>
          <Txt variant="label" tone="secondary">
            {params.from ? `Invite from ${params.from}` : 'Invite someone, or join with their code.'}
          </Txt>
        </View>
      </View>

      {!isPremium ? (
        <Card variant="outline">
          <Txt variant="label" tone="danger">
            Partners need the Plus plan on both sides.
          </Txt>
        </Card>
      ) : null}

      <Segmented<'invite' | 'join'>
        value={mode}
        onChange={(v) => { setMode(v); setError(null); }}
        options={[
          { key: 'invite', label: 'Invite someone' },
          { key: 'join', label: 'Join with a code' },
        ]}
      />

      {mode === 'invite' ? (
        <>
          {!created ? (
            <Card>
              <View style={{ gap: 12 }}>
                <TextField label="Their email (optional)" value={email} onChangeText={setEmail} placeholder="partner@example.com" keyboardType="email-address" autoCapitalize="none" hint="If they use Excerpts with this email, the invite appears in their app. Leave empty to share a code or QR instead." />
                <Txt variant="label" tone="secondary">
                  What may they see of your tasks?
                </Txt>
                <LevelPicker value={grant} onChange={setGrant} />
                {error ? (
                  <Txt variant="label" tone="danger">
                    {error}
                  </Txt>
                ) : null}
                <Button label="Create invite" icon="user-plus" size="lg" fullWidth loading={creating} disabled={!isPremium} onPress={makeInvite} />
              </View>
            </Card>
          ) : (
            <Card variant="tint">
              <View style={{ alignItems: 'center', gap: 14 }}>
                <Txt variant="micro" tone="secondary">
                  {created.invitee_email ? `INVITE FOR ${created.invitee_email.toUpperCase()}` : 'YOUR INVITE CODE'}
                </Txt>
                <Txt variant="display" style={{ fontSize: 34, letterSpacing: 4, fontVariant: ['tabular-nums'] }}>
                  {pretty(created.code)}
                </Txt>
                <View style={{ padding: 12, backgroundColor: '#FFFFFF', borderRadius: 20 }}>
                  <QRCode value={inviteLink(created.code)} size={180} color="#17151F" backgroundColor="#FFFFFF" />
                </View>
                <Txt variant="caption" tone="secondary" align="center">
                  {created.invitee_known ? 'They already use Excerpts — the invite is waiting in their Partners screen. ' : ''}
                  They can scan this, or type the code under Partners → Join. Valid for 7 days.
                </Txt>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button label="Share" icon="share-2" size="sm" onPress={shareInvite} style={{ flex: 1 }} />
                  <Button label={copied ? 'Copied' : 'Copy code'} icon={copied ? 'check' : 'copy'} size="sm" variant="secondary" onPress={copyCode} style={{ flex: 1 }} />
                </View>
                <Button label="Done" variant="ghost" size="sm" onPress={() => router.replace('/partners')} />
              </View>
            </Card>
          )}
        </>
      ) : (
        <Card>
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
              <View style={{ flex: 1 }}>
                <TextField label="Their code" value={code} onChangeText={(v) => setCode(normalizeCode(v))} placeholder="ABCD-EFGH" autoCapitalize="characters" />
              </View>
              <Button label="Scan" icon="camera" variant="secondary" onPress={() => setScanning(true)} />
            </View>
            <Txt variant="label" tone="secondary">
              What may they see of your tasks?
            </Txt>
            <LevelPicker value={joinGrant} onChange={setJoinGrant} />
            {error ? (
              <Txt variant="label" tone="danger">
                {error}
              </Txt>
            ) : null}
            <Button label="Join" icon="check" size="lg" fullWidth loading={joining} disabled={!isPremium} onPress={join} />
          </View>
        </Card>
      )}

      <ScannerModal visible={scanning} onClose={() => setScanning(false)} onCode={(c) => { setCode(c); setScanning(false); hapticSuccess(); }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center' }}>
        <Feather name="shield" size={13} color={theme.colors.textTertiary} />
        <Txt variant="caption" tone="tertiary" align="center">
          Each side chooses separately what the other may see, and can change it later.
        </Txt>
      </View>
    </Screen>
  );
}

function pretty(code: string): string {
  const c = normalizeCode(code);
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

/** Full-screen QR scanner: accepts the app's invite link or a bare 8-character code. */
function ScannerModal({ visible, onClose, onCode }: { visible: boolean; onClose: () => void; onCode: (code: string) => void }) {
  const theme = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [handled, setHandled] = useState(false);

  useEffect(() => {
    if (!visible) {
      setHandled(false);
      return;
    }
    suspendLock(120_000);
    if (!permission?.granted) requestPermission().catch(() => undefined);
    return () => resumeLock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const onScanned = ({ data }: { data: string }) => {
    if (handled) return;
    const fromLink = codeFromUrl(data);
    const bare = normalizeCode(data);
    const code = fromLink ?? (CODE_RE.test(bare) ? bare : null);
    if (!code) return;
    setHandled(true);
    onCode(code);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {permission?.granted ? (
          <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={onScanned} />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 }}>
            <Txt variant="heading" style={{ color: '#FFFFFF' }} align="center">
              Camera access is needed to scan the code
            </Txt>
            <Button label="Allow camera" size="sm" onPress={() => requestPermission()} />
          </View>
        )}
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, padding: 20, paddingTop: 56, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Txt variant="heading" style={{ color: '#FFFFFF' }}>
            Scan your partner's QR
          </Txt>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' }}>
            <Feather name="x" size={20} color="#FFFFFF" />
          </Pressable>
        </View>
        <View style={{ position: 'absolute', left: '15%', right: '15%', top: '30%', aspectRatio: 1, borderWidth: 3, borderColor: theme.colors.accent, borderRadius: 24 }} />
      </View>
    </Modal>
  );
}
