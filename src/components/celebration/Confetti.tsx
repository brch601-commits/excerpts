import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, View, useWindowDimensions } from 'react-native';

const COLORS = ['#5436E8', '#CFC5F6', '#2BB673', '#F5A524', '#E5484D', '#1FA2D9', '#D946A8', '#FFFFFF'];

interface Piece {
  x: number;
  drift: number;
  delay: number;
  duration: number;
  size: number;
  color: string;
  spin: number;
  round: boolean;
}

/** Lightweight confetti burst drawn with Animated (no native dependency). */
export function Confetti({ count = 44, onDone }: { count?: number; onDone?: () => void }) {
  const { width, height } = useWindowDimensions();
  const progress = useRef(new Animated.Value(0)).current;

  const pieces = useMemo<Piece[]>(
    () =>
      Array.from({ length: count }, (_, i) => ({
        x: Math.random() * width,
        drift: (Math.random() - 0.5) * 160,
        delay: Math.random() * 350,
        duration: 1500 + Math.random() * 900,
        size: 7 + Math.random() * 7,
        color: COLORS[i % COLORS.length],
        spin: (Math.random() > 0.5 ? 1 : -1) * (360 + Math.random() * 540),
        round: Math.random() > 0.65,
      })),
    [count, width],
  );

  useEffect(() => {
    progress.setValue(0);
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: 2600,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    anim.start(({ finished }: { finished: boolean }) => {
      if (finished) onDone?.();
    });
    return () => anim.stop();
  }, [progress, onDone]);

  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, pointerEvents: 'none' }}>
      {pieces.map((p, i) => {
        const start = p.delay / 2600;
        const end = Math.min(1, (p.delay + p.duration) / 2600);
        const translateY = progress.interpolate({
          inputRange: [0, start, end, 1],
          outputRange: [-40, -40, height + 40, height + 40],
        });
        const translateX = progress.interpolate({
          inputRange: [0, start, (start + end) / 2, end, 1],
          outputRange: [p.x, p.x, p.x + p.drift, p.x - p.drift * 0.4, p.x - p.drift * 0.4],
        });
        const rotate = progress.interpolate({
          inputRange: [0, start, end, 1],
          outputRange: ['0deg', '0deg', `${p.spin}deg`, `${p.spin}deg`],
        });
        const opacity = progress.interpolate({
          inputRange: [0, start, Math.max(start + 0.01, end - 0.15), end, 1],
          outputRange: [0, 1, 1, 0, 0],
        });
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: p.size,
              height: p.round ? p.size : p.size * 1.6,
              borderRadius: p.round ? p.size / 2 : 2,
              backgroundColor: p.color,
              opacity,
              transform: [{ translateX }, { translateY }, { rotate }],
            }}
          />
        );
      })}
    </View>
  );
}
