import { Platform } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

export default function RootLayout() {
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
