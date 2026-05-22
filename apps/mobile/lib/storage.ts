import AsyncStorage from '@react-native-async-storage/async-storage';

const KEYS = {
  apiUrl: 'syq.apiUrl',
  studentId: 'syq.studentId',
} as const;

export async function getApiUrl(): Promise<string | null> {
  return AsyncStorage.getItem(KEYS.apiUrl);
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
