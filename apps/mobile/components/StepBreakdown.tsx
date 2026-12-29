import { StyleSheet, Text, View } from 'react-native';
import type { DrillStep } from '@syq/shared';

export function StepBreakdown({ steps }: { steps: DrillStep[] }) {
  return (
    <View style={styles.list}>
      {steps.map((step, i) => (
        <View key={i} style={styles.step}>
          {step.note ? <Text style={styles.note}>{step.note}</Text> : null}
          <Text style={styles.equation}>{step.equation}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 8 },
  step: { backgroundColor: '#eff6ff', borderRadius: 12, padding: 12, alignItems: 'center', gap: 2 },
  note: { fontSize: 15, color: '#1d4ed8' },
  equation: { fontSize: 30, fontWeight: '700', color: '#111' },
});
