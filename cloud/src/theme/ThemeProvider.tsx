import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';

import { useApp } from '@/state/AppProvider';
import { buildTheme, type Theme } from '@/theme/tokens';

const ThemeContext = createContext<Theme>(buildTheme('light'));

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { settings } = useApp();
  const system = useColorScheme();
  const theme = useMemo(() => {
    const scheme =
      settings.theme === 'system' ? (system === 'dark' ? 'dark' : 'light') : settings.theme;
    return buildTheme(scheme);
  }, [settings.theme, system]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
