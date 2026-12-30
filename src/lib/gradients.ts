export type GradientStop = { color: string; position: number };
export type LinearGradient = { angle: number; stops: Array<GradientStop> };

export function parseGradient(value: string): LinearGradient | null {
  const match = /^linear-gradient\((\d+(?:\.\d+)?)deg,\s*(.+)\)$/i.exec(value);
  if (!match?.[1] || !match[2]) {
    return null;
  }
  const stops: Array<GradientStop> = [];
  for (const part of match[2].split(",")) {
    const stop = /^\s*(#[\da-f]{6}|#[\da-f]{3})\s+(\d+(?:\.\d+)?)%\s*$/i.exec(part);
    if (!stop?.[1] || stop[2] === undefined) {
      return null;
    }
    const position = Number(stop[2]);
    if (position > 100 || position < (stops.at(-1)?.position ?? 0)) {
      return null;
    }
    const hex = stop[1].slice(1);
    stops.push({
      color:
        hex.length === 3
          ? `#${hex
              .split("")
              .map((digit) => digit + digit)
              .join("")}`
          : stop[1],
      position,
    });
  }
  return stops.length >= 2 ? { angle: Number(match[1]), stops } : null;
}

export function makeGradient({ angle, stops }: LinearGradient): string {
  return `linear-gradient(${angle}deg, ${stops.map(({ color, position }) => `${color} ${position}%`).join(", ")})`;
}

export function spaceGradientColors(colors: ReadonlyArray<string>): Array<GradientStop> {
  return colors.map((color, index) => ({ color, position: Number(((index * 100) / (colors.length - 1)).toFixed(2)) }));
}
