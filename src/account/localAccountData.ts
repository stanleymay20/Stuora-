import AsyncStorage from '@react-native-async-storage/async-storage';

// Device-local data the app keeps per account: the chosen city, the arrival plan, funding
// notes and saved provider results. Account deletion (GDPR Art. 17) must remove these too, or
// the device keeps data keyed to an account that no longer exists. Only this
// account's keys are touched; other accounts on a shared device keep theirs.
export function isLocalAccountKey(key: string, userId: string): boolean {
  return key === 'stuora.selected-city.' + userId
    || key === 'arrival-guide:v1:' + userId
    || key.startsWith('funding:' + userId + ':')
    || key.startsWith('gismate:provider-saved:' + userId + ':');
}

/** Throws unless every entry of this account is really gone, so that the app can say so. */
export async function forgetLocalAccountData(userId: string): Promise<number> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error('unknown account');
  const mine = (await AsyncStorage.getAllKeys()).filter(key => isLocalAccountKey(key, userId));
  if (mine.length) await AsyncStorage.multiRemove(mine);
  if ((await AsyncStorage.getAllKeys()).some(key => isLocalAccountKey(key, userId))) throw new Error('entries left');
  return mine.length;
}
