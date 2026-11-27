import { Feather } from '@expo/vector-icons';
import React from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { hapticSelection } from '@/services/haptics';
import { useTheme } from '@/theme/ThemeProvider';

const ICONS: Record<string, { icon: string; label: string }> = {
  index: { icon: 'home', label: 'Home' },
  calendar: { icon: 'calendar', label: 'Calendar' },
  notes: { icon: 'edit-3', label: 'Notes' },
  money: { icon: 'credit-card', label: 'Expenses' },
  insights: { icon: 'bar-chart-2', label: 'Insights' },
};

interface TabBarProps {
  state: { index: number; routes: { key: string; name: string; params?: object }[] };
  // Typed loosely on purpose: the real BottomTabBarProps.navigation is a large
  // generic helper object; we only call navigate() and emit().
  navigation: {
    navigate: (...args: any[]) => void;
    emit: (...args: any[]) => any;
  };
}

/** The floating dark pill with a light-purple active bubble from the reference. */
export function FloatingTabBar({ state, navigation }: TabBarProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        pointerEvents: 'box-none',
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: Math.max(insets.bottom, 12) + 4,
        alignItems: 'center',
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          backgroundColor: theme.colors.navPill,
          borderRadius: theme.radius.pill,
          padding: 6,
          gap: 4,
          height: theme.spacing.navHeight,
          alignItems: 'center',
          shadowColor: theme.colors.shadow,
          shadowOpacity: 0.25,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 8 },
          elevation: 10,
        }}
      >
        {state.routes.map((route, index) => {
          const focused = state.index === index;
          const meta = ICONS[route.name] ?? { icon: 'circle', label: route.name };
          return (
            <Pressable
              key={route.key}
              accessibilityRole="button"
              accessibilityState={focused ? { selected: true } : {}}
              accessibilityLabel={meta.label}
              onPress={() => {
                const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !event.defaultPrevented) {
                  hapticSelection();
                  navigation.navigate(route.name, route.params);
                }
              }}
              style={{
                width: 52,
                height: 52,
                borderRadius: 26,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: focused ? theme.colors.navActiveBg : 'transparent',
              }}
            >
              <Feather name={meta.icon} size={20} color={focused ? theme.colors.navActiveIcon : theme.colors.navIcon} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
