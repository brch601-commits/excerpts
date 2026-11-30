import React from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '@/components/ui/Button';
import { Txt } from '@/components/ui/Typography';
import { useTheme } from '@/theme/ThemeProvider';

interface ScreenProps {
  children?: React.ReactNode;
  scroll?: boolean;
  /** Leave room for the floating tab bar. */
  tabBarInset?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  keyboard?: boolean;
  refreshControl?: React.ReactElement;
}

export function Screen({ children, scroll = true, tabBarInset, style, contentStyle, keyboard, refreshControl }: ScreenProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const bottomPad = (tabBarInset ? theme.spacing.navHeight + 28 : 24) + insets.bottom;

  const body = scroll ? (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={[
        {
          paddingHorizontal: theme.spacing.gutter,
          paddingTop: insets.top + 8,
          paddingBottom: bottomPad,
          gap: theme.spacing.lg,
        },
        contentStyle,
      ]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={refreshControl}
      contentInsetAdjustmentBehavior="never"
    >
      {children}
    </ScrollView>
  ) : (
    <View
      style={[
        {
          flex: 1,
          paddingHorizontal: theme.spacing.gutter,
          paddingTop: insets.top + 8,
          paddingBottom: tabBarInset ? 0 : insets.bottom,
        },
        contentStyle,
      ]}
    >
      {children}
    </View>
  );

  const content = keyboard ? (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {body}
    </KeyboardAvoidingView>
  ) : (
    body
  );

  return <View style={[{ flex: 1, backgroundColor: theme.colors.background }, style]}>{content}</View>;
}

interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: React.ReactNode;
  compact?: boolean;
}

export function ScreenHeader({ title, subtitle, onBack, right, compact }: ScreenHeaderProps) {
  const theme = useTheme();
  return (
    <View style={{ gap: compact ? 4 : 10 }}>
      {onBack || right ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          {onBack ? <IconButton icon="arrow-left" onPress={onBack} accessibilityLabel="Back" /> : <View />}
          <View style={{ flexDirection: 'row', gap: 10 }}>{right}</View>
        </View>
      ) : null}
      <View>
        <Txt variant={compact ? 'title' : 'display'}>{title}</Txt>
        {subtitle ? (
          <Txt variant="label" tone="secondary" style={{ marginTop: 2 }}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      <View style={{ height: 0, backgroundColor: theme.colors.border }} />
    </View>
  );
}
