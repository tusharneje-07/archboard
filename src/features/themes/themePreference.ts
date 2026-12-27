import { Schema } from "effect";

const themePreferenceSchema = Schema.Literals(["system", "light", "dark"]);
export type ThemePreference = typeof themePreferenceSchema.Type;

const THEME_STORAGE_KEY = "archboard-theme-preference";

export function readThemePreference(): ThemePreference {
  try {
    const storedValue: unknown = localStorage.getItem(THEME_STORAGE_KEY);
    return Schema.is(themePreferenceSchema)(storedValue) ? storedValue : "light";
  } catch {
    return "light";
  }
}

export function saveThemePreference(preference: ThemePreference): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Theme preference remains active for the current session when storage is unavailable.
  }
}
