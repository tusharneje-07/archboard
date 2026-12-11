import { z } from "zod";

export const themePreferenceSchema = z.enum(["system", "light", "dark"]);
export type ThemePreference = z.infer<typeof themePreferenceSchema>;

const THEME_STORAGE_KEY = "archboard-theme-preference";

export function readThemePreference(): ThemePreference {
  try {
    const storedValue: unknown = localStorage.getItem(THEME_STORAGE_KEY);
    return themePreferenceSchema.catch("system").parse(storedValue);
  } catch {
    return "system";
  }
}

export function saveThemePreference(preference: ThemePreference): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Theme preference remains active for the current session when storage is unavailable.
  }
}
