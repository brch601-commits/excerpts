import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { recordError } from '@/services/crashLog';
import { hapticSelection } from '@/services/haptics';
import { useTheme } from '@/theme/ThemeProvider';

const TABS: Record<string, { icon: string; label: string; href: string }> = {
  index: { icon: 'home', label: 'Home', href: '/(tabs)' },
  calendar: { icon: 'calendar', label: 'Calendar', href: '/(tabs)/calendar' },
  notes: { icon: 'edit-3', label: 'Notes', href: '/(tabs)/notes' },
  money: { icon: 'credit-card', label: 'Expenses', href: '/(tabs)/money' },
  insights: { icon: 'bar-chart-2', label: 'Insights', href: '/(tabs)/insights' },
};

interface TabBarProps {
  state: { index: number; routes: { key: string; name: string; params?: object }[] };
  // Typed loosely on purpose: the real BottomTabBarProps.navigation is a large
  // generic helper object; we only use emit() for the tabPress event.
  navigation: {
    emit?: (...args: any[]) => any;
    dispatch?: (...args: any[]) => any;
  };
}

/**
 * The floating dark pill with a light-purple active bubble from the reference.
 *
 * Navigation goes through the Expo Router (`router.navigate(href)`) rather than
 * React Navigation's name-based `navigate(route.name)`: since Expo Router 58
 * every action must be a complete href, and the name-based call is rejected in
 * release builds.
 */
export function FloatingTabBar({ state, navigation }: TabBarProps) {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const goTo = (route: { key: string; name: string; params?: object }, focused: boolean) => {
    let prevented = false;
    try {
      const event = navigation.emit?.({ type: 'tabPress', target: route.key, canPreventDefault: true });
      prevented = !!event?.defaultPrevented;
    } catch (e) {
      recordError(e, 'tabPress emit');
    }
    if (focused || prevented) return;
    hapticSelection();
    const href = TABS[route.name]?.href ?? `/(tabs)/${route.name}`;
    try {
      router.navigate(href);
    } catch (e) {
      recordError(e, `router.navigate(${href})`);
      try {
        navigation.dispatch?.({ type: 'JUMP_TO', payload: { name: route.name, params: route.params } });
      } catch (e2) {
        recordError(e2, `dispatch JUMP_TO ${route.name}`);
      }
    }
  };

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
          const meta = TABS[route.name] ?? { icon: 'circle', label: route.name, href: `/(tabs)/${route.name}` };
          return (
            <Pressable
              key={route.key}
              accessibilityRole="button"
              accessibilityState={focused ? { selected: true } : {}}
              accessibilityLabel={meta.label}
              onPress={() => goTo(route, focused)}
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
