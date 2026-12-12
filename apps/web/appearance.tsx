import { useLayoutEffect } from 'react';
import { Check } from 'lucide-react';
import { store, useStore } from '@landscapelogics/studio/app/store';
import { readStudioTheme, studioThemes } from '@landscapelogics/studio/app/themes';
import './appearance.css';

function useSelectedTheme() {
  return useStore((s) => readStudioTheme(s.config.webTheme ?? s.config.theme));
}

export function useStudioTheme() {
  const theme = useSelectedTheme();
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.studioTheme = theme;
    const color = getComputedStyle(root).getPropertyValue('--bg').trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
  }, [theme]);
}

export function AppearanceSettings() {
  const selected = useSelectedTheme();
  return (
    <fieldset className="appearance-settings" aria-describedby="appearance-save-hint">
      <legend>Appearance</legend>
      <p id="appearance-save-hint">Choose a theme. Your choice is saved in this browser.</p>
      <div className="theme-grid">
        {studioThemes.map(({ id, name, description }) => (
          <label key={id} className="theme-choice">
            <input
              type="radio"
              name="studio-theme"
              value={id}
              checked={selected === id}
              onChange={() => store.set((s) => ({ config: { ...s.config, webTheme: id } }))}
            />
            <span className="theme-card">
              <span className="theme-preview" data-studio-theme={id} aria-hidden="true">
                <span className="theme-preview-rail"><i /><i /><i /></span>
                <span className="theme-preview-page"><b>Aa</b><i /></span>
              </span>
              <span className="theme-caption">
                <span><strong>{name}</strong><small>{description}</small></span>
                <span className="theme-mark" aria-hidden="true">{selected === id && <Check size={10} strokeWidth={3} />}</span>
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
