import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * Detects whether the virtual on-screen keyboard is open on mobile web or native.
 * On mobile web, compares visualViewport.height against innerHeight * 0.78
 * so the Bottom Tab Bar and Floating Mini Player hide immediately while typing.
 */
export function useKeyboardOpen(): boolean {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const vv = window.visualViewport;
      const check = () => {
        if (!vv) {
          setIsOpen(false);
          return;
        }
        const open = vv.height < window.innerHeight * 0.78;
        setIsOpen(open);
      };
      check();
      vv?.addEventListener('resize', check);
      vv?.addEventListener('scroll', check);
      window.addEventListener('resize', check);
      return () => {
        vv?.removeEventListener('resize', check);
        vv?.removeEventListener('scroll', check);
        window.removeEventListener('resize', check);
      };
    }

    const showSub = Keyboard.addListener('keyboardDidShow', () => setIsOpen(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setIsOpen(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return isOpen;
}
