import { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

const MAX_LENGTH = 4;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '确定'];

export function NumberPad({
  value,
  onChange,
  onSubmit,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  const press = (key: string) => {
    if (key === '确定') onSubmit();
    else if (key === '⌫') onChange(value.slice(0, -1));
    else if (value.length < MAX_LENGTH) onChange(value + key);
  };

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key === 'Enter' ? '确定' : e.key === 'Backspace' ? '⌫' : e.key;
      if (!KEYS.includes(key)) return;
      // Capture phase: otherwise Enter also re-presses whichever pad key still has focus.
      e.preventDefault();
      e.stopPropagation();
      if (key !== '确定' || (value !== '' && !e.repeat)) press(key);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  return (
    <View style={styles.pad}>
      {KEYS.map((key) => {
        const isSubmit = key === '确定';
        const disabled = isSubmit && value === '';
        return (
          <Pressable
            key={key}
            style={[styles.key, isSubmit && styles.submit, disabled && styles.off]}
            disabled={disabled}
            onPress={() => press(key)}
            accessibilityRole="button"
            accessibilityLabel={key === '⌫' ? '删除' : key}
          >
            <Text style={[styles.keyText, isSubmit && styles.submitText]}>{key}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  key: {
    width: '31.5%',
    height: 64,
    borderRadius: 14,
    backgroundColor: '#f3f4f6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  submit: { backgroundColor: '#16a34a' },
  keyText: { fontSize: 30, fontWeight: '600', color: '#111' },
  submitText: { color: '#fff', fontSize: 24 },
  off: { opacity: 0.4 },
});
