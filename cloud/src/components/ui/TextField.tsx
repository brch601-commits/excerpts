import React from 'react';
import { TextInput, View, type StyleProp, type ViewStyle } from 'react-native';

import { Txt } from '@/components/ui/Typography';
import { useTheme } from '@/theme/ThemeProvider';

interface TextFieldProps {
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  multiline?: boolean;
  keyboardType?: 'default' | 'numeric' | 'decimal-pad' | 'number-pad' | 'email-address';
  autoFocus?: boolean;
  maxLength?: number;
  hint?: string;
  error?: string;
  style?: StyleProp<ViewStyle>;
  returnKeyType?: 'done' | 'next' | 'go' | 'search';
  onSubmitEditing?: () => void;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  secureTextEntry?: boolean;
  testID?: string;
}

export function TextField({
  label,
  value,
  onChangeText,
  placeholder,
  multiline,
  keyboardType,
  autoFocus,
  maxLength,
  hint,
  error,
  style,
  returnKeyType,
  onSubmitEditing,
  autoCapitalize = 'sentences',
  secureTextEntry,
  testID,
}: TextFieldProps) {
  const theme = useTheme();
  return (
    <View style={[{ gap: 6 }, style]}>
      {label ? (
        <Txt variant="label" tone="secondary">
          {label}
        </Txt>
      ) : null}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.textTertiary}
        multiline={multiline}
        keyboardType={keyboardType}
        autoFocus={autoFocus}
        maxLength={maxLength}
        returnKeyType={returnKeyType}
        onSubmitEditing={onSubmitEditing}
        autoCapitalize={autoCapitalize}
        secureTextEntry={secureTextEntry}
        testID={testID}
        style={{
          minHeight: multiline ? 96 : 50,
          paddingHorizontal: 16,
          paddingVertical: multiline ? 12 : 0,
          borderRadius: theme.radius.input,
          backgroundColor: theme.colors.inputBg,
          borderWidth: 1,
          borderColor: error ? theme.colors.danger : theme.colors.border,
          color: theme.colors.text,
          fontSize: 15,
          textAlignVertical: multiline ? 'top' : 'center',
        }}
      />
      {error ? (
        <Txt variant="caption" tone="danger">
          {error}
        </Txt>
      ) : hint ? (
        <Txt variant="caption" tone="tertiary">
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}
