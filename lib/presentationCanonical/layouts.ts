/** Versioned layout vocabulary shared by browser and export renderers. */
export const CANONICAL_PRESENTATION_VERSION = "root-presentation/1" as const;

export const PRESENTATION_TOKENS = {
  colours: {
    ink: "173F35",
    paper: "F6F4ED",
    accent: "C9DCAB",
    teal: "2C796D",
    coral: "D87862",
    muted: "547067",
    white: "FFFFFF",
    line: "D9DED4",
  },
  typography: { family: "Arial", titleWeight: 700, bodyWeight: 400 },
  spacing: { pageMargin: 0.55, cardGap: 0.18, radius: 0.14 },
  page: { widthInches: 13.333333, heightInches: 7.5, ratio: "16:9" },
} as const;

export const PRESENTATION_LAYOUTS = {
  hero: { composition: "split", artwork: "panel", density: "low" },
  divider: { composition: "centered", artwork: "optional-background", density: "low" },
  framework: { composition: "steps-or-cards", artwork: "optional-panel", density: "medium" },
  evidence: { composition: "known-and-unknown", artwork: "optional-panel", density: "medium" },
  exercise: { composition: "activity-prompt", artwork: "optional-panel", density: "low" },
  summary: { composition: "takeaways-and-next-step", artwork: "optional-panel", density: "medium" },
} as const;

/** Shared safe areas: browser percentages and export coordinates derive from this 16:9 grid. */
export const PRESENTATION_GEOMETRY = {
  page: { width: 13.333333, height: 7.5 },
  margin: { left: 0.72, right: 0.66, top: 0.42, bottom: 0.32 },
  // Root Calm's panel composition gives artwork 46% of the full slide height and
  // width. Keep exported slide artwork/text areas aligned with that audience canvas.
  textColumn: { x: 0.72, width: 6.25, right: 6.97 },
  artworkPanel: { x: 7.2, y: 0, width: 6.133333, height: 7.5 },
  audiencePrompt: { x: 0.72, y: 6.0, width: 6.25, height: 0.62 },
  footer: { y: 7.02, height: 0.2 },
} as const;

export function contrastRatio(foreground: string, background: string): number {
  const luminance = (hex: string) => {
    const channels = hex.replace(/^#/, "").match(/[a-f\d]{2}/gi) || [];
    const rgb = channels.slice(0, 3).map(channel => {
      const value = parseInt(channel, 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    const [r = 0, g = 0, b = 0] = rgb;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const a = luminance(foreground), b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export type PresentationLayout = keyof typeof PRESENTATION_LAYOUTS;

export function isPresentationLayout(value: unknown): value is PresentationLayout {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(PRESENTATION_LAYOUTS, value);
}

export function layoutForLegacySlide(value: unknown, index: number): PresentationLayout {
  if (isPresentationLayout(value)) return value;
  const raw = String(value || "").toLowerCase();
  if (/hero|cover|opening/.test(raw)) return "hero";
  if (/divider|section/.test(raw)) return "divider";
  if (/evidence|measure|data/.test(raw)) return "evidence";
  if (/exercise|activity|reflection/.test(raw)) return "exercise";
  if (/summary|close|takeaway/.test(raw)) return "summary";
  return index === 0 ? "hero" : "framework";
}
