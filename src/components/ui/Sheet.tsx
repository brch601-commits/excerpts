import React, { useEffect, useRef } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '@/components/ui/Button';
import { Txt } from '@/components/ui/Typography';
import { useTheme } from '@/theme/ThemeProvider';

interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  /** Max height as a fraction of the screen (default 0.9). */
  maxHeight?: number;
  scroll?: boolean;
}

/** Bottom sheet rendered through a native Modal with a slide-up animation. */
export function Sheet({ visible, onClose, title, children, footer, maxHeight = 0.9, scroll = true }: SheetProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: visible ? 260 : 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [visible, progress]);

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [40, 0] });

  const body = scroll ? (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 12, gap: 16 }}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={{ paddingHorizontal: 20, paddingBottom: 12, gap: 16, flexShrink: 1 }}>{children}</View>
  );

  return (
    <Modal visible={visible} transparent statusBarTranslucent onRequestClose={onClose} animationType="fade">
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          onPress={onClose}
          accessibilityLabel="Close"
          style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: theme.colors.overlay }}
        />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <Animated.View
            style={{
              transform: [{ translateY }],
              backgroundColor: theme.colors.background,
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              paddingTop: 10,
              paddingBottom: insets.bottom + 12,
              maxHeight: `${Math.round(maxHeight * 100)}%`,
            }}
          >
            <View style={{ alignItems: 'center', marginBottom: 6 }}>
              <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: theme.colors.border }} />
            </View>
            {title ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: 20,
                  paddingBottom: 12,
                }}
              >
                <Txt variant="title">{title}</Txt>
                <IconButton icon="x" onPress={onClose} size={36} accessibilityLabel="Close" />
              </View>
            ) : null}
            {body}
            {footer ? <View style={{ paddingHorizontal: 20, paddingTop: 8, gap: 10 }}>{footer}</View> : null}
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}
