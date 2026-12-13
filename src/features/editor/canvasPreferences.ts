export type CanvasGridStyle = "plain" | "dots" | "squares";

const CANVAS_GRID_PREFERENCE_KEY = "archboard-canvas-grid";
const CANVAS_BACKGROUND_COLOR_PREFERENCE_KEY = "archboard-canvas-background-color";

export function readCanvasGridStylePreference(): CanvasGridStyle {
  try {
    const preference = localStorage.getItem(CANVAS_GRID_PREFERENCE_KEY);
    if (preference === "plain" || preference === "off") {
      return "plain";
    }
    if (preference === "squares") {
      return "squares";
    }
    return "dots";
  } catch {
    return "dots";
  }
}

export function writeCanvasGridStylePreference(style: CanvasGridStyle): void {
  try {
    localStorage.setItem(CANVAS_GRID_PREFERENCE_KEY, style);
  } catch {
    // The grid preference remains active for the current session if storage is unavailable.
  }
}

export function readCanvasBackgroundColorPreference(): string | null {
  try {
    const preference = localStorage.getItem(CANVAS_BACKGROUND_COLOR_PREFERENCE_KEY);
    return preference && /^#[\da-f]{6}$/i.test(preference) ? preference.toUpperCase() : null;
  } catch {
    return null;
  }
}

export function writeCanvasBackgroundColorPreference(color: string): void {
  try {
    localStorage.setItem(CANVAS_BACKGROUND_COLOR_PREFERENCE_KEY, color);
  } catch {
    // The background color remains active for the current session if storage is unavailable.
  }
}
