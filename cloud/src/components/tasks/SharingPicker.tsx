import { Feather } from '@expo/vector-icons';
import React from 'react';
import { View } from 'react-native';

import { Chip } from '@/components/ui/Chip';
import { Txt } from '@/components/ui/Typography';
import type { Partner } from '@/services/partners';
import { useTheme } from '@/theme/ThemeProvider';
import type { TaskSharing } from '@/types';

interface SharingPickerProps {
  partners: Partner[];
  sharing: TaskSharing;
  pairId: string | null;
  onChange: (sharing: TaskSharing, pairId: string | null) => void;
}

/**
 * "Just me" keeps the task private. "Share" lets partners see it according to
 * the level you granted them. "Joint with X" puts it in the joint list, so it
 * shows up in both to-do lists (needs level 4 in either direction).
 */
export function SharingPicker({ partners, sharing, pairId, onChange }: SharingPickerProps) {
  const theme = useTheme();
  const jointPartners = partners.filter((p) => p.i_grant >= 4 || p.they_grant >= 4);
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Feather name="users" size={13} color={theme.colors.textSecondary} />
        <Txt variant="label" tone="secondary">
          Accountability partner
        </Txt>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Chip label="Just me" icon="lock" small selected={sharing === 'private'} onPress={() => onChange('private', null)} />
        <Chip label="Share with partner" icon="eye" small selected={sharing === 'shared'} onPress={() => onChange('shared', null)} />
        {jointPartners.map((p) => (
          <Chip key={p.pair_id} label={`Joint with ${p.name}`} icon="git-merge" small selected={sharing === 'joint' && pairId === p.pair_id} onPress={() => onChange('joint', p.pair_id)} />
        ))}
      </View>
      <Txt variant="caption" tone="tertiary">
        {sharing === 'private'
          ? 'Only you see this task.'
          : sharing === 'shared'
            ? 'Partners see it according to the level you gave them — progress only, the list, or the list with tick-off.'
            : 'This task appears in both your to-do lists; either of you can tick it off.'}
      </Txt>
    </View>
  );
}
