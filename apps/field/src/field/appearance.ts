import { useEffect, useState } from 'react';
import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import { isNativeField } from './native';

export const themeChoices = ['system', 'light', 'dark'] as const;
type Appearance = typeof themeChoices[number];
const storageKey = 'groundwork-field-appearance';

export function useAppearance() {
  const [appearance, setAppearance] = useState<Appearance>(() => {
    const stored = localStorage.getItem(storageKey);
    return stored === 'light' || stored === 'dark' ? stored : 'system';
  });

  useEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)');
    function applyTheme() {
      const dark = appearance === 'dark' || (appearance === 'system' && query.matches);
      const root = document.documentElement;
      root.dataset.theme = dark ? 'dark' : 'light';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#15201b' : '#fcfdf9');
      if (isNativeField) {
        void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
      }
    }
    localStorage.setItem(storageKey, appearance);
    applyTheme();
    query.addEventListener('change', applyTheme);
    return () => query.removeEventListener('change', applyTheme);
  }, [appearance]);

  return { appearance, setAppearance };
}
