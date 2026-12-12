import 'react-native-url-polyfill/auto';
import * as ExpoCrypto from 'expo-crypto';
import { installNativePkceCrypto } from '../account/nativePkceCrypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { validateBackendConfig } from './config';

// Public project identifiers only. Authorization comes from Auth + RLS.
// Never configure this client with a service-role or secret key.
const { url, key } = validateBackendConfig({
  mode: process.env.EXPO_PUBLIC_STUORA_ENV,
  url: process.env.EXPO_PUBLIC_SUPABASE_URL,
  key: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  webOrigin: process.env.EXPO_PUBLIC_STUORA_WEB_ORIGIN,
  webOriginAlias: process.env.EXPO_PUBLIC_STUORA_WEB_ORIGIN_ALIAS,
}, Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : undefined);
if (Platform.OS !== 'web') {
  installNativePkceCrypto(globalThis, ExpoCrypto.getRandomValues, data =>
    ExpoCrypto.digest(ExpoCrypto.CryptoDigestAlgorithm.SHA256, data));
}
// Captured BEFORE the client initialises: supabase-js may rewrite the URL.
export const initialAuthUrl = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.href : null;
export const supabase = createClient<Database>(url, key, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: Platform.OS === 'web',
    // Gen-3 audit: PKCE binds every email link to the device that requested it
    // (prevents login CSRF via an attacker's implicit-flow #access_token link).
    flowType: 'pkce',
    // No custom lock: supabase-js 2.117 coordinates refreshes itself and warns
    // on every start when a lock is passed.
  },
});
