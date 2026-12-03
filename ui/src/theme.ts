export type AccentOption = {
  id: string;
  label: string;
  value: string;
};

export const ACCENTS: AccentOption[] = [
  { id: 'lilac', label: 'Лиловый', value: '#9a8fb8' },
  { id: 'ice', label: 'Ледяной', value: '#7fa6c9' },
  { id: 'moss', label: 'Мшистый', value: '#84ab8d' },
  { id: 'ember', label: 'Тлеющий', value: '#c08b6e' },
  { id: 'bone', label: 'Костяной', value: '#c3bcae' },
];

export const ACCENT_KEY = 'corax.accent';
export const MOTION_KEY = 'corax.motion';
export const DENSITY_KEY = 'corax.density';

export type Density = 'normal' | 'compact';

function withAlpha(hex: string, alpha: number) {
  const value = hex.replace('#', '');
  const parsed = Number.parseInt(value, 16);
  if (!Number.isFinite(parsed) || value.length !== 6) return hex;
  const r = (parsed >> 16) & 255;
  const g = (parsed >> 8) & 255;
  const b = parsed & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function applyAccent(value: string) {
  const root = document.documentElement;
  root.style.setProperty('--accent', value);
  root.style.setProperty('--accent-dim', withAlpha(value, 0.18));
}

export function savedAccent(): string | null {
  try {
    return localStorage.getItem(ACCENT_KEY);
  } catch {
    return null;
  }
}

export function saveAccent(value: string) {
  try {
    localStorage.setItem(ACCENT_KEY, value);
  } catch {
    // storage can be unavailable; the accent still applies for this run
  }
}

export function applyMotion(enabled: boolean) {
  document.documentElement.dataset.motion = enabled ? 'on' : 'off';
}

export function savedMotion(): boolean {
  try {
    return localStorage.getItem(MOTION_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveMotion(enabled: boolean) {
  try {
    localStorage.setItem(MOTION_KEY, enabled ? 'on' : 'off');
  } catch {
    // ignore
  }
}

export function applyDensity(value: Density) {
  document.documentElement.dataset.density = value;
}

export function savedDensity(): Density {
  try {
    return localStorage.getItem(DENSITY_KEY) === 'compact' ? 'compact' : 'normal';
  } catch {
    return 'normal';
  }
}

export function saveDensity(value: Density) {
  try {
    localStorage.setItem(DENSITY_KEY, value);
  } catch {
    // ignore
  }
}
