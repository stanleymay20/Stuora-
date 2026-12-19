import { Platform } from 'react-native';

// react-native-web treats a Modal as a dialog (role="dialog", focus trap, Escape to
// close) only once its opening animation has finished. During the ~300 ms slide or
// fade it exposes aria-modal="true" with no dialog role and no focus trap
// (WCAG 4.1.2; axe aria-allowed-attr). On the web, modals therefore open without
// animation, so they are complete dialogs from the first frame. Native apps keep
// their platform animation.
export function modalAnimation(native: 'slide' | 'fade'): 'slide' | 'fade' | 'none' {
  return Platform.OS === 'web' ? 'none' : native;
}
