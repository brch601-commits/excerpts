import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Card } from '@/components/ui/Card';
import { Txt } from '@/components/ui/Typography';
import { hapticLight, hapticSuccess } from '@/services/haptics';
import { useTheme } from '@/theme/ThemeProvider';
import type { Quote } from '@/types';

interface QuoteCardProps {
  quote: Quote | null;
  onSaveToNote: () => void;
  onSaveToJournal: () => void;
}

/** Today's discipline quote, locked to the date by the rotation service. */
export function QuoteCard({ quote, onSaveToNote, onSaveToJournal }: QuoteCardProps) {
  const theme = useTheme();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!quote) return;
    hapticSuccess();
    await Clipboard.setStringAsync(`"${quote.text}" — ${quote.author}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const action = (icon: string, label: string, onPress: () => void) => (
    <Pressable
      onPress={() => {
        hapticLight();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }: { pressed: boolean }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 10,
        height: 30,
        borderRadius: 15,
        backgroundColor: theme.scheme === 'dark' ? theme.colors.surfaceAlt : 'rgba(255,255,255,0.6)',
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Feather name={icon} size={13} color={theme.colors.text} />
      <Txt variant="micro">{label}</Txt>
    </Pressable>
  );

  return (
    <Card variant="tint" padding={18}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <View
          style={{
            width: 28,
            height: 28,
            borderRadius: 14,
            backgroundColor: theme.colors.navPill,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Feather name="zap" size={13} color={theme.colors.navIcon} />
        </View>
        <Txt variant="micro" tone="secondary">
          TODAY'S DISCIPLINE
        </Txt>
      </View>
      {quote ? (
        <>
          <Txt variant="heading" style={{ fontSize: 17, lineHeight: 24, fontWeight: '500' }}>
            “{quote.text}”
          </Txt>
          <Txt variant="label" tone="secondary" style={{ marginTop: 8 }}>
            — {quote.author}
          </Txt>
        </>
      ) : (
        <Txt variant="body" tone="secondary">
          Loading today's quote…
        </Txt>
      )}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
        {action(copied ? 'check' : 'copy', copied ? 'Copied' : 'Copy', copy)}
        {action('file-text', 'To note', onSaveToNote)}
        {action('book-open', 'To journal', onSaveToJournal)}
      </View>
    </Card>
  );
}
