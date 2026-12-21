import AsyncStorage from '@react-native-async-storage/async-storage';

const KEYS = {
  apiUrl: 'syq.apiUrl',
  studentId: 'syq.studentId',
} as const;

export async function getApiUrl(): Promise<string | null> {
  const stored = await AsyncStorage.getItem(KEYS.apiUrl);
  if (stored) return stored;
  // When the Web bundle is served same-origin from the API host (NAS web case),
  // default to the page's origin so users don't have to configure anything.
  if (typeof window !== 'undefined' && typeof window.location !== 'undefined') {
    const { protocol, hostname, port, origin } = window.location;
    // Expo dev server (8081) never serves the API; split dev runs it on :3000 of the same host.
    if (port === '8081') return `${protocol}//${hostname}:3000`;
    return origin;
  }
  return null;
}

export async function setApiUrl(url: string): Promise<void> {
  await AsyncStorage.setItem(KEYS.apiUrl, url);
}

export async function getStudentId(): Promise<string | null> {
  return AsyncStorage.getItem(KEYS.studentId);
}

export async function setStudentId(id: string): Promise<void> {
  await AsyncStorage.setItem(KEYS.studentId, id);
}

export async function clearStudent(): Promise<void> {
  await AsyncStorage.removeItem(KEYS.studentId);
}
