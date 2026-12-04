import * as SQLite from 'expo-sqlite';

export async function openLawaihSqlite(dbName: string): Promise<any | null> {
  try {
    return await SQLite.openDatabaseAsync(dbName);
  } catch {
    return null;
  }
}
