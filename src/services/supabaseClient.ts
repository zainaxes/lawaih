import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

const SUPABASE_URL =
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  'https://nnfziizfwyicqfddckyk.supabase.co';

const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

export const supabase: SupabaseClient = createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  {
    auth: {
      persistSession: Platform.OS === 'web',
      autoRefreshToken: Platform.OS === 'web',
      detectSessionInUrl: false,
      storageKey: 'lawaih-public-auth-v1',
    },
  }
);
