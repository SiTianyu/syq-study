import { useEffect } from 'react';
import { Platform } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { getApiUrl } from '../lib/storage';
import { useStudentStore } from '../store/student';

export default function RootLayout() {
  const load = useStudentStore((s) => s.load);

  // A web refresh or deep link lands on an inner page without passing through home.
  useEffect(() => {
    void getApiUrl().then((url) => (url ? load() : undefined));
  }, [load]);

  return (
    <>
      <Stack
        screenOptions={{
          // headerLargeTitle is iOS-only; passing it through on web triggers
          // react-native-screens to write an array into a CSSStyleDeclaration.
          ...(Platform.OS === 'ios' ? { headerLargeTitle: true } : null),
        }}
      />
      <StatusBar style="auto" />
    </>
  );
}
