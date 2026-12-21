import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Subject } from '@syq/shared';

export const SUBJECT_LABEL: Record<Subject, string> = {
  chinese: '语文',
  math: '数学',
};

const SUBJECTS: Subject[] = ['chinese', 'math'];

export function SubjectToggle({
  value,
  onChange,
  disabled = false,
}: {
  value: Subject;
  onChange: (s: Subject) => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.row}>
      {SUBJECTS.map((s) => (
        <Pressable
          key={s}
          disabled={disabled}
          style={[styles.seg, value === s && styles.segActive]}
          onPress={() => onChange(s)}
        >
          <Text style={[styles.text, value === s && styles.textActive]}>{SUBJECT_LABEL[s]}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  seg: {
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#fff',
  },
  segActive: { backgroundColor: '#f59e0b', borderColor: '#f59e0b' },
  text: { fontSize: 15, color: '#444' },
  textActive: { color: '#fff', fontWeight: '600' },
});
