import PptxGenJS from "pptxgenjs";
import { PDFDocument, rgb, pushGraphicsState, popGraphicsState, rectangle, clip, endPath, type PDFPage, type PDFFont } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import sharp from "sharp";
import { audienceSlide } from "@/lib/presentationAudience";
import { creativeDirection, presenterSections, ROOT_PRESET } from "@/lib/creativeDirection";
import { NOTO_SANS_BOLD, NOTO_SANS_REGULAR } from "@/lib/presentationExportFonts.server";

const WIDTH = 13.333333;
const HEIGHT = 7.5;
const PDF_WIDTH = 960;
const PDF_HEIGHT = 540;
const IMAGE_LIMIT = 12 * 1024 * 1024;
const SLIDE_LIMIT = 80;
const COLORS = {
  ink: "173F35", paper: "F6F4ED", accent: "C9DCAB", muted: "547067",
  divider: "DAE5D4", evidence: "EEE8D6", exercise: "E6EDEE", summary: "F1F6EC",
  line: "A8BDAC", white: "FFFFFF", prompt: "E2EADB",
};

type Json = Record<string, unknown>;
export type PresentationExportInput = {
  title: string;
  content: Json;
  artwork?: Record<number, Uint8Array>;
};

function object(value: unknown): Json { return value && typeof value === "object" && !Array.isArray(value) ? value as Json : {}; }
function text(value: unknown): string { return typeof value === "string" ? value.trim() : ""; }
function hex(value: string) { return rgb(parseInt(value.slice(0, 2), 16) / 255, parseInt(value.slice(2, 4), 16) / 255, parseInt(value.slice(4, 6), 16) / 255); }
const LEGACY_LAYOUTS = ["hero", "divider", "framework", "evidence", "exercise", "reflection", "summary"] as const;
export function presentationSlideExportStyle(slideInput: unknown, hasArtwork: boolean) {
  const stored = object(slideInput);
  const slide = audienceSlide(slideInput);
  const direction = creativeDirection(stored.creative_direction);
  return {
    layout: direction?.layout || (LEGACY_LAYOUTS.includes(slide.layout as typeof LEGACY_LAYOUTS[number]) ? slide.layout : "framework"),
    direction,
    // Match SolutionSlide: a valid direction explicitly set to "none" wins;
    // legacy slides show their selected image as a low-opacity background.
    artworkMode: direction ? direction.artwork : hasArtwork ? "legacy" : "none",
  } as const;
}

function slideRows(input: PresentationExportInput) {
  const slides = Array.isArray(input.content?.slides) ? input.content.slides : [];
  if (!slides.length || slides.length > SLIDE_LIMIT) throw new Error("This presentation has no slides or exceeds the export limit.");
  return slides.map((raw: unknown, index: number) => {
    const slide = audienceSlide(raw);
    const stored = object(raw);
    const artwork = input.artwork?.[index];
    const style = presentationSlideExportStyle(raw, Boolean(artwork));
    return { ...slide, ...style, notes: text(stored.speaker_notes), artwork };
  });
}

function deliveryNotes(input: PresentationExportInput, notes: string) {
  const duration = text(input.content?.duration || input.content?.estimated_learning_time);
  const guidance = [
    "Facilitator delivery guidance",
    duration ? `Recorded presentation length: ${duration}. Follow the slide-level Timing notes and adjust discussion time to fit.` : "Check the slide-level Timing notes and agree the overall session length before delivery.",
    "This deck can be led by Root Health, an introducer or consultant, or an employer trainer, in person or online. Adapt participation (for example, spoken/pair discussion in person or chat/polls/breakout rooms online) to the audience and platform.",
    "Use relevant organisational procedures where a concern is raised. Educational material does not replace investigation, safeguarding, reasonable adjustments, legal duties, or appropriate organisational action.",
  ].join("\n\n");
  const sections = presenterSections(notes).filter((section) => section.body).map((section) => `${section.title}:\n${section.body}`);
  return [guidance, ...sections].join("\n\n");
}

function addPptxText(slide: PptxGenJS.Slide, value: string, options: PptxGenJS.TextPropsOptions) {
  if (!value) return;
  slide.addText(value, { fontFace: "Arial", margin: 0, breakLine: false, valign: "middle", ...options });
}

function addPptxArt(slide: PptxGenJS.Slide, bytes: Uint8Array, x: number, y: number, w: number, h: number) {
  slide.addImage({ data: `image/png;base64,${Buffer.from(bytes).toString("base64")}`, x, y, w, h, transparency: 0 });
}

function renderPptxSlide(pptx: PptxGenJS, slideData: ReturnType<typeof slideRows>[number], index: number, total: number, title: string, input: PresentationExportInput) {
  const slide = pptx.addSlide();
  const layout = slideData.layout;
  const dark = layout === "hero" || slideData.direction?.contrast === "dark";
  const bg = layout === "hero" ? COLORS.ink : layout === "divider" ? COLORS.divider : layout === "evidence" ? COLORS.evidence : layout === "exercise" || layout === "reflection" ? COLORS.exercise : layout === "summary" ? COLORS.summary : COLORS.paper;
  slide.background = { color: bg };
  const artMode = slideData.artworkMode;
  if (slideData.artwork && artMode === "background") {
    addPptxArt(slide, slideData.artwork, 0, 0, WIDTH, HEIGHT);
    slide.addShape("rect", { x: 0, y: 0, w: WIDTH, h: HEIGHT, line: { color: bg, transparency: 100 }, fill: { color: dark ? COLORS.ink : COLORS.paper, transparency: 7 } });
  } else if (slideData.artwork && artMode === "legacy") {
    addPptxArt(slide, slideData.artwork, 0, 0, WIDTH, HEIGHT);
    slide.addShape("rect", { x: 0, y: 0, w: WIDTH, h: HEIGHT, line: { color: bg, transparency: 100 }, fill: { color: bg, transparency: 88 } });
  } else if (slideData.artwork && artMode === "panel") {
    addPptxArt(slide, slideData.artwork, 8.7, 0.55, 4.1, 5.9);
  }

  const titleColor = dark ? COLORS.paper : COLORS.ink;
  const bodyColor = dark ? COLORS.paper : COLORS.ink;
  const hasPanelArt = !!slideData.artwork && artMode === "panel";
  const left = 0.72;
  const textWidth = hasPanelArt ? 7.55 : 11.85;
  const kicker = layout === "evidence" ? "PROPOSED MEASUREMENT PLAN" : layout === "exercise" ? "PAUSE & REFLECT" : layout === "divider" ? `SECTION ${String(index + 1).padStart(2, "0")}` : "ROOT / LEARNING & PRACTICE";
  addPptxText(slide, kicker, { x: left, y: 0.52, w: textWidth, h: 0.24, fontSize: layout === "divider" ? 18 : 9, bold: true, charSpacing: 1.6, color: dark ? COLORS.accent : COLORS.muted });
  addPptxText(slide, slideData.slide_title || "Untitled slide", { x: left, y: layout === "divider" ? 1.34 : layout === "hero" ? 1.2 : 1.08, w: textWidth, h: layout === "hero" || layout === "divider" ? 1.25 : 0.85, fontSize: layout === "hero" || layout === "divider" ? 32 : 25, bold: true, color: titleColor, breakLine: false, fit: "shrink" });
  if (index === 0) {
    const duration = text(input.content?.duration || input.content?.estimated_learning_time);
    if (duration) addPptxText(slide, duration, { x: left, y: 0.82, w: textWidth, h: 0.22, fontSize: 10, color: dark ? COLORS.accent : COLORS.muted });
  }

  const bullets = slideData.bullets.filter(Boolean).slice(0, 10);
  if (layout === "hero" || layout === "divider") {
    bullets.forEach((bullet: string, i: number) => addPptxText(slide, bullet, { x: left + (layout === "hero" ? 0.14 : 0), y: 3.0 + i * 0.5, w: textWidth - 0.3, h: 0.4, fontSize: 16, color: bodyColor, breakLine: false, fit: "shrink", bullet: false }));
    if (layout === "hero") slide.addShape("line", { x: left, y: 2.78, w: 0.05, h: 1.2, line: { color: COLORS.accent, width: 3 } });
  } else if (layout === "framework") {
    const gap = Math.min(0.76, 3.85 / Math.max(bullets.length, 1));
    bullets.forEach((bullet: string, i: number) => {
      const y = 2.22 + i * gap;
      slide.addShape("line", { x: left, y, w: textWidth, h: 0, line: { color: COLORS.line, width: 1 } });
      addPptxText(slide, String(i + 1).padStart(2, "0"), { x: left + 0.12, y: y + 0.1, w: 0.55, h: 0.3, fontSize: 12, bold: true, color: COLORS.muted });
      addPptxText(slide, bullet, { x: left + 0.82, y: y + 0.06, w: Math.min(10.7, textWidth - 0.82), h: Math.max(0.38, gap - 0.1), fontSize: 16, color: bodyColor, fit: "shrink", valign: "top" });
    });
  } else if (layout === "evidence") {
    slide.addShape("rect", { x: left, y: 2.22, w: 3.2, h: 2.65, line: { color: COLORS.line, transparency: 100 }, fill: { color: "E2DDCC" } });
    addPptxText(slide, "PLAN\nNot a measured result", { x: left + 0.23, y: 2.8, w: 2.75, h: 1.1, fontSize: 21, bold: true, color: COLORS.muted, breakLine: false, fit: "shrink" });
    const evidenceTextWidth = hasPanelArt ? Math.max(1, left + textWidth - 4.25) : 8.1;
    bullets.forEach((bullet: string, i: number) => addPptxText(slide, bullet, { x: 4.25, y: 2.26 + i * 0.58, w: evidenceTextWidth, h: 0.46, fontSize: 16, color: bodyColor, fit: "shrink" }));
  } else if (layout === "exercise") {
    const prompt = slideData.audience_prompt || bullets[0] || "Take a moment to reflect.";
    addPptxText(slide, prompt, { x: left, y: 2.18, w: hasPanelArt ? textWidth : 11.65, h: 1.0, fontSize: 23, bold: true, color: bodyColor, fit: "shrink", valign: "top" });
    bullets.filter((b: string) => b !== prompt).slice(0, 4).forEach((bullet: string, i: number) => addPptxText(slide, `${i + 1}.  ${bullet}`, { x: hasPanelArt ? left : left + (i % 2) * 5.8, y: 3.55 + (hasPanelArt ? i : Math.floor(i / 2)) * (hasPanelArt ? 0.58 : 0.78), w: hasPanelArt ? textWidth - 0.3 : 5.25, h: hasPanelArt ? 0.48 : 0.58, fontSize: 15, color: bodyColor, fit: "shrink" }));
  } else {
    bullets.forEach((bullet: string, i: number) => {
      const y = 2.2 + i * 0.62;
      slide.addShape("line", { x: left, y, w: textWidth, h: 0, line: { color: COLORS.line, width: 1 } });
      addPptxText(slide, String(i + 1).padStart(2, "0"), { x: left + 0.12, y: y + 0.12, w: 0.7, h: 0.32, fontSize: 13, color: COLORS.muted });
      addPptxText(slide, bullet, { x: left + 1, y: y + 0.07, w: Math.min(10.7, textWidth - 1), h: 0.48, fontSize: 17, color: bodyColor, fit: "shrink" });
    });
  }
  if (slideData.audience_prompt && layout !== "exercise") {
    slide.addShape("roundRect", { x: left, y: 5.75, w: textWidth, h: 0.54, rectRadius: 0.08, line: { color: COLORS.prompt, transparency: 100 }, fill: { color: COLORS.prompt } });
    addPptxText(slide, slideData.audience_prompt, { x: left + 0.18, y: 5.85, w: textWidth - 0.36, h: 0.32, fontSize: 11, color: COLORS.ink, fit: "shrink" });
  }
  slide.addShape("line", { x: 0.72, y: 6.68, w: 11.88, h: 0, line: { color: dark ? COLORS.accent : COLORS.muted, transparency: 55, width: 0.6 } });
  addPptxText(slide, "ROOT HEALTH", { x: 0.72, y: 6.82, w: 2, h: 0.2, fontSize: 8, bold: true, charSpacing: 1, color: dark ? COLORS.accent : COLORS.muted });
  addPptxText(slide, `${String(index + 1).padStart(2, "0")} / ${String(total).padStart(2, "0")}`, { x: 11.3, y: 6.82, w: 1.3, h: 0.2, fontSize: 8, align: "right", color: dark ? COLORS.accent : COLORS.muted });
  slide.addNotes(deliveryNotes(input, slideData.notes));
  return slide;
}

export async function buildEditablePptx(input: PresentationExportInput): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = "Root Health Ops";
  pptx.subject = `${text(input.content?.duration || input.content?.estimated_learning_time)} presentation export`.trim();
  pptx.title = text(input.title) || "Root Health presentation";
  pptx.company = "Root Health";
  pptx.theme = { headFontFace: "Arial", bodyFontFace: "Arial" };
  const slides = slideRows(input);
  slides.forEach((slide, index) => renderPptxSlide(pptx, slide, index, slides.length, input.title, input));
  const result = await pptx.write({ outputType: "nodebuffer", compression: true });
  return Buffer.isBuffer(result) ? result : Buffer.from(result as ArrayBuffer);
}

function wrap(value: string, font: PDFFont, size: number, width: number) {
  const characters = new Set(font.getCharacterSet());
  const clean = [...value.normalize("NFC")].map((character) => character === "\n" || character === "\t" || characters.has(character.codePointAt(0)!) ? character : "?").join("").replace(/\t/g, " ");
  const lines: string[] = [];
  for (const paragraph of clean.split(/\r?\n/)) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) > width && line) { lines.push(line); line = word; }
      else line = candidate;
    }
    lines.push(line);
  }
  return lines;
}

function pdfText(page: PDFPage, value: string, font: PDFFont, size: number, x: number, top: number, width: number, color: ReturnType<typeof rgb>, lineHeight = size * 1.35, maxLines = 5) {
  const lines = wrap(value, font, size, width).slice(0, maxLines);
  lines.forEach((line, i) => page.drawText(line, { x, y: PDF_HEIGHT - top - size - i * lineHeight, size, font, color }));
  return top + lines.length * lineHeight;
}

export async function buildSlidePdf(input: PresentationExportInput): Promise<Buffer> {
  const rows = slideRows(input);
  const pdf = await PDFDocument.create();
  pdf.setTitle(text(input.title) || "Root Health presentation");
  pdf.setAuthor("Root Health Ops");
  pdf.setSubject(text(input.content?.duration || input.content?.estimated_learning_time));
  pdf.registerFontkit(fontkit);
  const regular = await pdf.embedFont(Buffer.from(NOTO_SANS_REGULAR, "base64"), { subset: true });
  const bold = await pdf.embedFont(Buffer.from(NOTO_SANS_BOLD, "base64"), { subset: true });
  for (const [index, s] of rows.entries()) {
    const page = pdf.addPage();
    page.setSize(PDF_WIDTH, PDF_HEIGHT);
    const dark = s.layout === "hero" || s.direction?.contrast === "dark";
    const bgHex = s.layout === "hero" ? COLORS.ink : s.layout === "divider" ? COLORS.divider : s.layout === "evidence" ? COLORS.evidence : s.layout === "exercise" || s.layout === "reflection" ? COLORS.exercise : s.layout === "summary" ? COLORS.summary : COLORS.paper;
    page.drawRectangle({ x: 0, y: 0, width: PDF_WIDTH, height: PDF_HEIGHT, color: hex(bgHex) });
    const artMode = s.artworkMode;
    if (s.artwork && (artMode === "background" || artMode === "panel" || artMode === "legacy")) {
      const image = await pdf.embedPng(s.artwork);
      const fullSlide = artMode === "background" || artMode === "legacy";
      const x = fullSlide ? 0 : 610;
      const y = fullSlide ? 0 : 52;
      const w = fullSlide ? PDF_WIDTH : 298;
      const h = fullSlide ? PDF_HEIGHT : 430;
      const scale = Math.max(w / image.width, h / image.height);
      const dw = image.width * scale, dh = image.height * scale;
      const focal = s.direction?.focal === "left" ? 0 : s.direction?.focal === "right" ? 1 : 0.5;
      const imageX = x - (dw - w) * focal;
      const imageY = y - (dh - h) / 2;
      if (fullSlide) {
        page.drawImage(image, { x: imageX, y: imageY, width: dw, height: dh });
      } else {
        page.pushOperators(pushGraphicsState(), rectangle(x, y, w, h), clip(), endPath());
        try {
          page.drawImage(image, { x: imageX, y: imageY, width: dw, height: dh });
        } finally {
          page.pushOperators(popGraphicsState());
        }
      }
      if (artMode === "background") page.drawRectangle({ x: 0, y: 0, width: PDF_WIDTH, height: PDF_HEIGHT, color: hex(dark ? COLORS.ink : COLORS.paper), opacity: 0.92 });
      if (artMode === "legacy") page.drawRectangle({ x: 0, y: 0, width: PDF_WIDTH, height: PDF_HEIGHT, color: hex(bgHex), opacity: 0.88 });
    }
    const main = hex(dark ? COLORS.paper : COLORS.ink);
    const muted = hex(dark ? COLORS.accent : COLORS.muted);
    const left = 52;
    const hasPanelArt = Boolean(s.artwork && artMode === "panel");
    const textWidth = hasPanelArt ? 530 : 856;
    const kicker = s.layout === "evidence" ? "PROPOSED MEASUREMENT PLAN" : s.layout === "exercise" ? "PAUSE & REFLECT" : s.layout === "divider" ? `SECTION ${String(index + 1).padStart(2, "0")}` : "ROOT / LEARNING & PRACTICE";
    pdfText(page, kicker, bold, s.layout === "divider" ? 16 : 9, left, 38, textWidth, muted, 12, 1);
    if (index === 0) {
      const duration = text(input.content?.duration || input.content?.estimated_learning_time);
      if (duration) pdfText(page, duration, regular, 10, left, 56, textWidth, muted, 12, 1);
    }
    pdfText(page, s.slide_title || "Untitled slide", bold, s.layout === "hero" || s.layout === "divider" ? 32 : 25, left, s.layout === "hero" ? 88 : 80, textWidth, main, 38, 2);
    let top = s.layout === "hero" || s.layout === "divider" ? 215 : 185;
    if (s.layout === "evidence") {
      page.drawRectangle({ x: left, y: PDF_HEIGHT - 430, width: 235, height: 170, color: hex("E2DDCC") });
      pdfText(page, "PLAN\nNot a measured result", bold, 21, left + 18, 265, 200, muted, 29, 3);
      s.bullets.slice(0, 7).forEach((bullet: string, i: number) => pdfText(page, bullet, regular, 16, 320, 188 + i * 39, hasPanelArt ? Math.max(1, left + textWidth - 320) : 580, main, 20, 2));
    } else if (s.layout === "framework" || s.layout === "summary") {
      s.bullets.slice(0, 7).forEach((bullet: string, i: number) => {
        const y = top + i * 44;
        page.drawLine({ start: { x: left, y: PDF_HEIGHT - y }, end: { x: hasPanelArt ? left + textWidth : PDF_WIDTH - left, y: PDF_HEIGHT - y }, thickness: 0.7, color: hex(COLORS.line) });
        pdfText(page, String(i + 1).padStart(2, "0"), bold, 12, left + 8, y + 8, 42, muted, 15, 1);
        pdfText(page, bullet, regular, 16, left + 60, y + 6, hasPanelArt ? textWidth - 60 : 770, main, 20, 2);
      });
    } else if (s.layout === "exercise") {
      const prompt = s.audience_prompt || s.bullets[0] || "Take a moment to reflect.";
      top = pdfText(page, prompt, bold, 23, left, 185, hasPanelArt ? textWidth : 850, main, 29, 3) + 26;
      s.bullets.filter((bullet: string) => bullet !== prompt).slice(0, 4).forEach((bullet: string, i: number) => pdfText(page, `${i + 1}. ${bullet}`, regular, 15, hasPanelArt ? left : left + (i % 2) * 430, top + (hasPanelArt ? i : Math.floor(i / 2)) * (hasPanelArt ? 43 : 68), hasPanelArt ? textWidth : 390, main, 20, 2));
    } else {
      s.bullets.slice(0, 7).forEach((bullet: string, i: number) => {
        pdfText(page, bullet, regular, 18, left + (s.layout === "hero" ? 10 : 0), top + i * 39, textWidth - 8, main, 24, 2);
      });
    }
    if (s.audience_prompt && s.layout !== "exercise") {
      page.drawRectangle({ x: left, y: 42, width: textWidth, height: 44, color: hex(COLORS.prompt) });
      pdfText(page, s.audience_prompt, regular, 11, left + 12, PDF_HEIGHT - 79, textWidth - 24, hex(COLORS.ink), 14, 2);
    }
    page.drawLine({ start: { x: left, y: 36 }, end: { x: PDF_WIDTH - left, y: 36 }, thickness: 0.6, color: muted });
    page.drawText("ROOT HEALTH", { x: left, y: 20, size: 8, font: bold, color: muted });
    page.drawText(`${String(index + 1).padStart(2, "0")} / ${String(rows.length).padStart(2, "0")}`, { x: PDF_WIDTH - 105, y: 20, size: 8, font: regular, color: muted });
  }
  return Buffer.from(await pdf.save());
}

export function safePresentationFilename(value: unknown, extension: "pptx" | "pdf") {
  const slug = text(value).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 72) || "presentation";
  return `${slug}.${extension}`;
}

export function extractTenantStoragePath(value: unknown, organisationId: string, resourceId: string, supabaseUrl: string) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const base = new URL(supabaseUrl);
    const url = new URL(value);
    if (url.origin !== base.origin || url.search || url.hash || url.username || url.password) return null;
    const prefix = "/storage/v1/object/public/resource-library-images/";
    if (!url.pathname.startsWith(prefix)) return null;
    const decoded = url.pathname.slice(prefix.length).split("/").map((part) => decodeURIComponent(part));
    if (decoded.some((part) => !part || part === "." || part === ".." || /[\\/\0]/.test(part))) return null;
    const path = decoded.join("/");
    const org = organisationId;
    const resource = resourceId;
    const slug = (input: string) => input.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
    const allowed = path.startsWith(`${org}/${resource}/`) || path.startsWith(`${org}/presentations/`) || path.startsWith(`uploaded-slide-art/${slug(org)}/${slug(resource)}/`);
    return allowed ? path : null;
  } catch { return null; }
}

/**
 * Earlier AI slide artwork was stored at
 * presentations/<presentation-slug>/<slide>-<timestamp>-<uuid>.png, before
 * organisation IDs were added to storage paths. This only recognises that
 * exact generated-art shape; callers must also verify tenant-only references
 * in resource_library before downloading it.
 */
export function extractLegacyGeneratedPresentationStoragePath(value: unknown, slideInput: unknown, title: unknown, supabaseUrl: string) {
  const slide = object(slideInput);
  if (slide.active_image_source !== "ai" || typeof value !== "string" || value.trim() !== text(slide.generated_image_url)) return null;
  try {
    const base = new URL(supabaseUrl);
    const url = new URL(value);
    if (url.origin !== base.origin || url.search || url.hash || url.username || url.password) return null;
    const prefix = "/storage/v1/object/public/resource-library-images/";
    if (!url.pathname.startsWith(prefix)) return null;
    const decoded = url.pathname.slice(prefix.length).split("/").map((part) => decodeURIComponent(part));
    if (decoded.some((part) => !part || part === "." || part === ".." || /[\\/\0]/.test(part))) return null;
    if (decoded.length !== 3 || decoded[0] !== "presentations") return null;
    const slug = (input: string) => input.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
    if (!slug(text(title)) || decoded[1] !== slug(text(title))) return null;
    const generatedFilename = /^[a-z0-9]+(?:-[a-z0-9]+)*-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.png$/i;
    if (!generatedFilename.test(decoded[2])) return null;
    return decoded.join("/");
  } catch { return null; }
}

/**
 * Earlier uploads used uploaded-artwork/<resource-slug>/<slide>-<timestamp>-<uuid>.<ext>
 * before tenant and resource IDs were added to the path. Callers must also
 * prove that the exact URL is referenced only by the requesting organisation.
 */
export function extractLegacyUploadedPresentationStoragePath(value: unknown, slideInput: unknown, title: unknown, supabaseUrl: string) {
  const slide = object(slideInput);
  if (slide.active_image_source !== "upload" || typeof value !== "string" || value.trim() !== text(slide.uploaded_image_url)) return null;
  try {
    const base = new URL(supabaseUrl);
    const url = new URL(value);
    if (url.origin !== base.origin || url.search || url.hash || url.username || url.password) return null;
    const prefix = "/storage/v1/object/public/resource-library-images/";
    if (!url.pathname.startsWith(prefix)) return null;
    const decoded = url.pathname.slice(prefix.length).split("/").map((part) => decodeURIComponent(part));
    if (decoded.some((part) => !part || part === "." || part === ".." || /[\\/\0]/.test(part))) return null;
    if (decoded.length !== 3 || decoded[0] !== "uploaded-artwork") return null;
    const slug = (input: string) => input.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
    const resourceSlug = slug(text(title));
    const slideSlug = slug(text(slide.slide_title));
    if (!resourceSlug || decoded[1] !== resourceSlug || !slideSlug) return null;
    const uploadedFilename = new RegExp(`^${slideSlug}-\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}-\\d{3}Z-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.(?:png|jpg|webp)$`, "i");
    if (!uploadedFilename.test(decoded[2])) return null;
    return decoded.join("/");
  } catch { return null; }
}

export async function normalizeArtwork(buffer: Buffer, focal: unknown, panel = false) {
  if (!buffer.length || buffer.length > IMAGE_LIMIT) throw new Error("Presentation artwork is empty or too large to export.");
  const position = focal === "left" ? "left" : focal === "right" ? "right" : "centre";
  return sharp(buffer, { limitInputPixels: 40_000_000 }).rotate().resize({ width: panel ? 820 : 1920, height: panel ? 1180 : 1080, fit: "cover", position, withoutEnlargement: true }).png().toBuffer();
}

export function resolveSlideArtworkSource(input: unknown) {
  const slide = object(input);
  return slide.active_image_source === "upload" ? text(slide.uploaded_image_url) : text(slide.generated_image_url || slide.uploaded_image_url);
}

export { COLORS as PRESENTATION_EXPORT_COLORS, ROOT_PRESET };
