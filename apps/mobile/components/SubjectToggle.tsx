import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { WrongRecordSubject } from '@syq/shared';

export const SUBJECT_LABEL: Record<WrongRecordSubject, string> = {
  chinese: '语文',
  math: '数学',
  english: '英语',
};

const DEFAULT_SUBJECTS: WrongRecordSubject[] = ['chinese', 'math'];

export function SubjectToggle<S extends WrongRecordSubject = 'chinese' | 'math'>({
  value,
  onChange,
  disabled = false,
  subjects = DEFAULT_SUBJECTS as S[],
}: {
  value: S;
  onChange: (s: S) => void;
  disabled?: boolean;
  subjects?: S[];
}) {
  return (
    <View style={styles.row}>
      {subjects.map((s) => (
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
