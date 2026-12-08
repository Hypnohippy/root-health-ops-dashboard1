import "server-only";
import PptxGenJS from "pptxgenjs";
import sharp from "sharp";
import { PDFDocument, rgb, StandardFonts, type PDFPage, type PDFFont } from "pdf-lib";
import type { CanonicalPresentation, CanonicalSlide } from "./model";
import { audiencePresentation } from "./model";
import { PRESENTATION_GEOMETRY } from "./layouts";

type Artwork = Uint8Array;

function addArtwork(slide: PptxGenJS.Slide, slideModel: CanonicalSlide, bytes: Artwork) {
  const data = `image/png;base64,${Buffer.from(bytes).toString("base64")}`;
  if (slideModel.artwork.placement === "background") {
    const { width, height } = PRESENTATION_GEOMETRY.page;
    slide.addImage({ data, x: 0, y: 0, w: width, h: height, sizing: { type: "cover", x: 0, y: 0, w: width, h: height } });
  } else {
    const box = PRESENTATION_GEOMETRY.artworkPanel;
    slide.addImage({ data, x: box.x, y: box.y, w: box.width, h: box.height, sizing: { type: "contain", x: box.x, y: box.y, w: box.width, h: box.height } });
  }
}

function slidePalette(item: CanonicalSlide) {
  // Mirrors solution-slides.css: Root Calm uses dark canvases for hero,
  // framework, exercise and summary, with light evidence/divider variants.
  const dark = ["hero", "framework", "exercise", "summary"].includes(item.layout) || item.artwork.contrast === "dark";
  const background = item.layout === "exercise" ? "244E43" : item.layout === "summary" ? "1D4B40" : item.layout === "divider" && !dark ? "DAE5D4" : dark ? "173F35" : "F6F4ED";
  return { dark, background };
}

function brandedTitle(model: CanonicalPresentation) {
  const employer = model.source.brief.employerName.trim();
  const intervention = model.source.brief.interventionName || model.source.brief.topic || model.title;
  return employer ? `${employer} — ${intervention}` : `Draft — ${intervention}`;
}

function addPptxArtworkContrast(slide: PptxGenJS.Slide, background: string) {
  const stops = [
    { x: 0, w: 7.48, opacity: 0.97 },
    { x: 7.48, w: 1.6, opacity: 0.92 },
    { x: 9.08, w: 1.25, opacity: 0.78 },
    { x: 10.33, w: 1.35, opacity: 0.58 },
    { x: 11.68, w: 1.653333, opacity: 0.16 },
  ];
  for (const stop of stops) slide.addShape("rect", { x: stop.x, y: 0, w: stop.w, h: PRESENTATION_GEOMETRY.page.height, line: { color: background, transparency: 100 }, fill: { color: background, transparency: Math.round((1 - stop.opacity) * 100) } });
}

function addText(slide: PptxGenJS.Slide, value: string, x: number, y: number, w: number, h: number, options: PptxGenJS.TextPropsOptions = {}) {
  if (!value) return;
  slide.addText(value, { x, y, w, h, fontFace: "Arial", margin: 0, breakLine: false, valign: "middle", color: "173F35", fit: "shrink", ...options });
}

function estimatePptxTextHeight(value: string, widthInches: number, fontSize: number, minimum = 0.42) {
  const charsPerLine = Math.max(18, Math.floor(widthInches * 72 / (fontSize * 0.52)));
  let lines = 1, lineLength = 0;
  for (const word of String(value || "").split(/\s+/).filter(Boolean)) {
    const next = lineLength ? lineLength + 1 + word.length : word.length;
    if (lineLength && next > charsPerLine) { lines++; lineLength = word.length; }
    else lineLength = next;
  }
  return Math.max(minimum, lines * fontSize * 1.25 / 72 + 0.12);
}

function addPptxSlide(pptx: PptxGenJS, model: CanonicalPresentation, item: CanonicalSlide, index: number, artwork?: Artwork) {
  const slide = pptx.addSlide();
  const { background, dark } = slidePalette(item);
  slide.background = { color: background };
  const hasBackgroundArt = !!artwork && item.artwork.placement === "background";
  const hasPanelArt = !!artwork && item.artwork.placement === "panel";
  if (hasBackgroundArt) { addArtwork(slide, item, artwork!); addPptxArtworkContrast(slide, background); }
  const ink = dark ? "FFFFFF" : "173F35";
  const employer = model.source.brief.employerName.trim();
  addText(slide, employer ? `ROOT HEALTH LEARNING  ·  ${employer}` : "ROOT HEALTH LEARNING  ·  DRAFT — ORGANISATION UNCONFIRMED", 0.72, 0.42, 8.8, 0.25, { fontSize: 9, bold: true, charSpacing: 1.2, color: dark ? "C9DCAB" : "547067" });
  const safeWidth = hasPanelArt || hasBackgroundArt ? PRESENTATION_GEOMETRY.textColumn.width : 11.9;
  addText(slide, item.audience.title || model.title, 0.72, 0.92, safeWidth, 0.8, { fontSize: 27, bold: true, color: ink });
  if (item.audience.purpose) addText(slide, item.audience.purpose, 0.72, 1.75, safeWidth, 0.7, { fontSize: 14, color: dark ? "E7EFE8" : "547067" });
  if (hasPanelArt) addArtwork(slide, item, artwork!);
  const statements = item.audience.statements.slice(0, 5), startY = item.audience.purpose ? 2.7 : 2.2;
  const colWidth = hasPanelArt || hasBackgroundArt ? PRESENTATION_GEOMETRY.textColumn.width : 11.7;
  if (item.layout === "divider") addText(slide, statements[0] || model.objective, hasPanelArt || hasBackgroundArt ? 0.82 : 1.2, 2.5, hasPanelArt || hasBackgroundArt ? colWidth : 10.9, 1.7, { fontSize: 28, bold: true, align: hasPanelArt || hasBackgroundArt ? "left" : "center", color: ink });
  else if (item.layout === "exercise") {
    const exerciseText = item.audience.prompt || statements[0] || "Discuss one practical response.";
    const remaining = item.audience.prompt ? statements : statements.slice(1);
    let y = startY;
    const promptHeight = Math.min(1.65, estimatePptxTextHeight(exerciseText, colWidth - 0.35, 22, 0.85));
    slide.addShape("rect", { x: 0.78, y: y + 0.05, w: 0.045, h: Math.max(0.55, promptHeight - 0.1), line: { color: "C9DCAB", transparency: 100 }, fill: { color: "C9DCAB" } });
    addText(slide, exerciseText, 0.98, y, colWidth - 0.32, promptHeight, { fontSize: 22, bold: true, color: ink, valign: "middle" });
    y += promptHeight + 0.16;
    for (const [step, text] of remaining.entries()) {
      const height = estimatePptxTextHeight(text, colWidth - 0.25, 15.5, 0.42);
      addText(slide, `${step + 1}.  ${text}`, 0.95, y, colWidth - 0.3, height, { fontSize: 15.5, color: ink, valign: "top" });
      y += height + 0.04;
    }
  } else statements.forEach((text, i) => {
    const card = item.layout === "framework" || item.layout === "summary", boxW = card ? Math.min(colWidth, 7.1) : colWidth, y = startY + i * (card ? 0.78 : 0.62);
    if (card) {
      slide.addShape("roundRect", { x: 0.78, y, w: boxW, h: 0.62, rectRadius: 0.08, line: { color: "D9DED4", transparency: 100 }, fill: { color: dark ? "2C796D" : "FFFFFF", transparency: dark ? 15 : 0 } });
      addText(slide, `${String(i + 1).padStart(2, "0")}   ${text}`, 1, y + 0.1, boxW - 0.42, 0.42, { fontSize: 15, color: ink });
    } else addText(slide, `-  ${text}`, 0.84, y, boxW, 0.5, { fontSize: 16, color: ink });
  });
  if (item.audience.prompt && item.layout !== "exercise" && item.layout !== "summary") {
    const prompt = PRESENTATION_GEOMETRY.audiencePrompt;
    slide.addShape("roundRect", { x: prompt.x - 0.08, y: prompt.y - 0.06, w: prompt.width + 0.16, h: prompt.height + 0.1, rectRadius: 0.06, line: { color: "D9DED4", transparency: 100 }, fill: { color: dark ? "173F35" : "FFFFFF", transparency: 5 } });
    addText(slide, item.audience.prompt, prompt.x, prompt.y, prompt.width, prompt.height, { fontSize: 12, italic: true, color: dark ? "FFFFFF" : "173F35" });
  }
  if (item.audience.prompt && item.layout === "summary") addText(slide, item.audience.prompt, 0.82, 6.1, safeWidth, 0.55, { fontSize: 13, bold: true, color: dark ? "E7EFE8" : "173F35" });
  addText(slide, `${String(index + 1).padStart(2, "0")} / ${String(model.slides.length).padStart(2, "0")}`, 11.8, PRESENTATION_GEOMETRY.footer.y, 0.8, PRESENTATION_GEOMETRY.footer.height, { fontSize: 9, align: "right", color: dark ? "C9DCAB" : "547067" });
  if (item.presenter.notes) slide.addNotes(item.presenter.notes);
}

export async function buildCanonicalPptx(model: CanonicalPresentation, artwork: Map<number, Artwork>) {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE"; pptx.author = "Root Health"; pptx.subject = model.objective; pptx.title = brandedTitle(model); pptx.company = model.source.brief.employerName.trim() || "Root Health";
  model.slides.forEach((item, index) => addPptxSlide(pptx, model, item, index, artwork.get(index)));
  return Buffer.from(await pptx.write({ outputType: "nodebuffer", compression: true }) as Buffer);
}

export type PdfTextFit = { lines: string[]; fontSize: number; lineHeight: number; height: number };

/** Wrap with the actual PDF font metrics. Character-count estimates break on real words. */
export function wrapPdfText(text: string, font: PDFFont, fontSize: number, width: number): string[] {
  const output: string[] = [];
  const splitLongWord = (word: string) => {
    const parts: string[] = []; let part = "";
    for (const character of Array.from(word)) {
      const next = part + character;
      if (part && font.widthOfTextAtSize(next, fontSize) > width) { parts.push(part); part = character; }
      else part = next;
    }
    if (part) parts.push(part);
    return parts;
  };
  for (const paragraph of String(text || "").replace(/\r/g, "").split("\n")) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (!words.length) { output.push(""); continue; }
    let line = "";
    for (const word of words) {
      const pieces = font.widthOfTextAtSize(word, fontSize) <= width ? [word] : splitLongWord(word);
      for (const piece of pieces) {
        const next = line ? `${line} ${piece}` : piece;
        if (line && font.widthOfTextAtSize(next, fontSize) > width) { output.push(line); line = piece; }
        else line = next;
      }
    }
    if (line) output.push(line);
  }
  return output.length ? output : [""];
}

/** Reduce type only as far as the readable floor; otherwise fail rather than silently clip. */
export function fitPdfText(text: string, font: PDFFont, width: number, maxHeight: number, preferredSize: number, minimumSize: number, leading = 1.22, context = "Audience text"): PdfTextFit {
  for (let size = preferredSize; size >= minimumSize; size -= 0.5) {
    const lines = wrapPdfText(text, font, size, width);
    const lineHeight = size * leading;
    const height = lines.length * lineHeight;
    if (height <= maxHeight) return { lines, fontSize: size, lineHeight, height };
  }
  throw new Error(`${context} does not fit its ${Math.round(width)} × ${Math.round(maxHeight)} point PDF text area at the minimum readable size.`);
}

function drawFittedText(page: PDFPage, text: string, font: PDFFont, x: number, top: number, width: number, maxHeight: number, preferredSize: number, minimumSize: number, color: ReturnType<typeof rgb>, options: { leading?: number; align?: "left" | "center" | "right"; italic?: boolean; context?: string } = {}) {
  const fit = fitPdfText(text, font, width, maxHeight, preferredSize, minimumSize, options.leading || 1.22, options.context);
  fit.lines.forEach((line, index) => {
    if (!line) return;
    const measured = font.widthOfTextAtSize(line, fit.fontSize);
    const offset = options.align === "center" ? Math.max(0, (width - measured) / 2) : options.align === "right" ? Math.max(0, width - measured) : 0;
    page.drawText(line, { x: x + offset, y: 540 - top - fit.fontSize - index * fit.lineHeight, size: fit.fontSize, font, color });
  });
  return fit;
}

function drawTopRectangle(page: PDFPage, x: number, top: number, width: number, height: number, color: ReturnType<typeof rgb>, borderColor?: ReturnType<typeof rgb>) {
  page.drawRectangle({ x, y: 540 - top - height, width, height, color, ...(borderColor ? { borderColor, borderWidth: 0.6 } : {}) });
}

function fittedItemHeights(items: string[], font: PDFFont, width: number, availableHeight: number, preferredSize: number, minimumSize: number, gap: number, card: boolean) {
  for (let size = preferredSize; size >= minimumSize; size -= 0.5) {
    const lineHeight = size * 1.22;
    const lines = items.map(item => wrapPdfText(item, font, size, width - (card ? 24 : 20)));
    const heights = lines.map(rows => Math.max(card ? 46 : lineHeight, rows.length * lineHeight + (card ? 20 : 8)));
    if (heights.reduce((sum, height) => sum + height, 0) + Math.max(0, items.length - 1) * gap <= availableHeight) return { size, lineHeight, lines, heights };
  }
  throw new Error("Audience slide content exceeds the available PDF layout height at the minimum readable size.");
}

function drawItems(page: PDFPage, items: string[], font: PDFFont, x: number, top: number, width: number, availableHeight: number, color: ReturnType<typeof rgb>, options: { card: boolean; background: ReturnType<typeof rgb>; border: ReturnType<typeof rgb>; preferredSize?: number; minimumSize?: number; gap?: number; prefix?: boolean } ) {
  if (!items.length) return 0;
  const gap = options.gap ?? 9;
  const fit = fittedItemHeights(items, font, width, availableHeight, options.preferredSize ?? 16, options.minimumSize ?? 13, gap, options.card);
  let y = top;
  items.forEach((item, index) => {
    const itemHeight = fit.heights[index];
    if (options.card) drawTopRectangle(page, x, y, width, itemHeight, options.background, options.border);
    const insetX = options.card ? 12 : 8;
    const insetY = options.card ? Math.max(8, (itemHeight - fit.lines[index].length * fit.lineHeight) / 2) : 0;
    fit.lines[index].forEach((line, row) => {
      if (!line) return;
      const value = row === 0 && options.prefix ? `•  ${line}` : line;
      page.drawText(value, { x: x + insetX, y: 540 - y - insetY - fit.size - row * fit.lineHeight, size: fit.size, font, color });
    });
    y += itemHeight + gap;
  });
  return y - top - gap;
}

export function fitExerciseLayout(prompt: string, statements: string[], font: PDFFont, width: number, availableHeight: number, promptFont: PDFFont = font) {
  // Fit the prompt and every audience point as one measured vertical flow. The
  // previous fixed-height prompt plus a sliced two-item list could collide or
  // silently discard exercise content on real commissioning briefs.
  for (let promptSize = 22; promptSize >= 15; promptSize -= 0.5) {
    const promptLines = wrapPdfText(prompt, promptFont, promptSize, width - 36);
    const promptLineHeight = promptSize * 1.2;
    const promptHeight = Math.max(58, promptLines.length * promptLineHeight + 26);
    const listTopGap = 12;
    const listAvailable = availableHeight - promptHeight - listTopGap;
    if (listAvailable < 0) continue;
    for (let size = 15.5; size >= 12; size -= 0.5) {
      const lineHeight = size * 1.22;
      const lines = statements.map(statement => wrapPdfText(statement, font, size, width - 36));
      const heights = lines.map(rows => Math.max(lineHeight, rows.length * lineHeight + 8));
      const gap = 6;
      const listHeight = heights.reduce((sum, value) => sum + value, 0) + Math.max(0, statements.length - 1) * gap;
      if (listHeight <= listAvailable) return { promptSize, promptLines, promptHeight, listSize: size, lines, heights, listGap: gap, listTopGap, totalHeight: promptHeight + listTopGap + listHeight };
    }
  }
  throw new Error("Audience exercise content exceeds the available PDF layout height at the minimum readable size.");
}

export async function buildCanonicalPdf(publicModel: ReturnType<typeof audiencePresentation>, artwork: Map<number, Artwork>) {
  const pdf = await PDFDocument.create(), W = 960, H = 540;
  pdf.setTitle(publicModel.employerName ? `${publicModel.employerName} — ${publicModel.title}` : `Draft — ${publicModel.title}`);
  const regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold), italic = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const ink = rgb(23 / 255, 63 / 255, 53 / 255), muted = rgb(84 / 255, 112 / 255, 103 / 255), paper = rgb(246 / 255, 244 / 255, 237 / 255), white = rgb(1, 1, 1);
  const line = rgb(217 / 255, 222 / 255, 212 / 255), accent = rgb(201 / 255, 220 / 255, 171 / 255);
  for (let index = 0; index < publicModel.slides.length; index++) {
    const item = publicModel.slides[index], page = pdf.addPage([W, H]);
    const palette = slidePalette(item as CanonicalSlide), dark = palette.dark;
    const bg = item.layout === "exercise" ? rgb(36 / 255, 78 / 255, 67 / 255) : item.layout === "summary" ? rgb(29 / 255, 75 / 255, 64 / 255) : item.layout === "divider" && !dark ? rgb(218 / 255, 229 / 255, 212 / 255) : dark ? ink : paper;
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: bg });
    const bytes = artwork.get(index), hasPanelArt = !!bytes && item.artwork.placement === "panel", hasBackgroundArt = !!bytes && item.artwork.placement === "background";
    if (bytes) {
      const panel = PRESENTATION_GEOMETRY.artworkPanel;
      const box = item.artwork.placement === "background" ? { x: 0, y: 0, width: W, height: H } : { x: panel.x * 72, y: H - (panel.y + panel.height) * 72, width: panel.width * 72, height: panel.height * 72 };
      // Match the browser renderer's object-fit: cover instead of shrinking the
      // artwork into a small centred thumbnail. Use the same crop in both exports.
      const source = Buffer.from(bytes);
      const metadata = await sharp(source, { limitInputPixels: 30_000_000 }).metadata();
      const crop = sharp(source, { limitInputPixels: 30_000_000 }).resize({ width: Math.round(box.width * 2), height: Math.round(box.height * 2), fit: "cover", position: "centre" });
      // JPEG artwork was previously re-encoded as a full-resolution PNG for every
      // page, inflating ordinary eight-slide PDFs well past 10 MB. Keep the same
      // crop and 2× output dimensions, embedding photographic/opaque art as JPEG;
      // retain PNG only when transparency needs to be preserved.
      const imageBytes = metadata.hasAlpha
        ? await crop.png().toBuffer()
        : await crop.jpeg({ quality: 88, mozjpeg: true }).toBuffer();
      const image = metadata.hasAlpha ? await pdf.embedPng(imageBytes) : await pdf.embedJpg(imageBytes);
      page.drawImage(image, { x: box.x, y: box.y, width: box.width, height: box.height });
      if (hasBackgroundArt) {
        const base = dark ? ink : item.layout === "exercise" ? rgb(232 / 255, 240 / 255, 239 / 255) : item.layout === "summary" ? rgb(240 / 255, 245 / 255, 233 / 255) : paper;
        const strips = [{ x: 0, w: 539, opacity: .97 }, { x: 539, w: 115, opacity: .92 }, { x: 654, w: 90, opacity: .78 }, { x: 744, w: 97, opacity: .58 }, { x: 841, w: 119, opacity: .16 }];
        for (const strip of strips) page.drawRectangle({ x: strip.x, y: 0, width: strip.w, height: H, color: base, opacity: strip.opacity });
      }
    }
    const body = dark ? white : ink, contentX = 52, contentWidth = hasPanelArt || hasBackgroundArt ? 450 : 850;
    const promptTop = item.layout === "summary" ? 458 : 432, footerTop = 513;
    const shortEmployer = publicModel.employerName.length > 72 ? `${publicModel.employerName.slice(0, 69).trimEnd()}…` : publicModel.employerName;
    const brand = shortEmployer ? `ROOT HEALTH LEARNING  ·  ${shortEmployer}` : "ROOT HEALTH LEARNING  ·  DRAFT — ORGANISATION UNCONFIRMED";
    drawFittedText(page, brand, regular, 52, 26, 550, 16, 9, 8, dark ? accent : muted, { leading: 1.1, context: `Slide ${index + 1} brand line` });
    const title = fitPdfText(item.audience.title || publicModel.title, bold, contentWidth, 76, 31, 22, 1.13, `Slide ${index + 1} title`);
    drawFittedText(page, item.audience.title || publicModel.title, bold, contentX, 61, contentWidth, 76, 31, 22, body, { leading: 1.13, context: `Slide ${index + 1} title` });
    let contentTop = 61 + title.height + 7;
    if (item.audience.purpose) {
      const purpose = fitPdfText(item.audience.purpose, regular, contentWidth, 44, 15, 12.5, 1.25, `Slide ${index + 1} purpose`);
      drawFittedText(page, item.audience.purpose, regular, contentX, contentTop, contentWidth, 44, 15, 12.5, dark ? white : muted, { leading: 1.25, context: `Slide ${index + 1} purpose` });
      contentTop += purpose.height + 12;
    }
    const statements = item.audience.statements.slice(0, 5);
    const contentBottom = item.layout === "exercise" ? footerTop - 16 : item.layout === "summary" ? 448 : promptTop - 16;
    const contentAvailable = contentBottom - contentTop;
    if (contentAvailable <= 0) throw new Error(`Audience header leaves no body area on slide ${index + 1}.`);
    if (item.layout === "divider") {
      const message = statements[0] || publicModel.objective;
      drawFittedText(page, message, bold, contentX + 12, contentTop + 14, contentWidth - 24, Math.min(contentAvailable - 18, 210), 27, 19, body, { align: hasPanelArt || hasBackgroundArt ? "left" : "center", leading: 1.16, context: `Slide ${index + 1} divider text` });
    } else if (item.layout === "exercise") {
      const exerciseText = item.audience.prompt || statements[0] || "Discuss one practical response.";
      const remaining = item.audience.prompt ? statements : statements.slice(1);
      const fit = fitExerciseLayout(exerciseText, remaining, regular, contentWidth, contentAvailable, bold);
      drawTopRectangle(page, contentX, contentTop + 5, 4, fit.promptHeight - 10, accent);
      drawFittedText(page, exerciseText, bold, contentX + 17, contentTop + 8, contentWidth - 22, fit.promptHeight - 16, fit.promptSize, fit.promptSize, body, { leading: 1.2, context: `Slide ${index + 1} exercise prompt` });
      if (remaining.length) drawItems(page, remaining.map((text, step) => `${step + 1}.  ${text}`), regular, contentX + 4, contentTop + fit.promptHeight + fit.listTopGap, contentWidth - 8, contentAvailable - fit.promptHeight - fit.listTopGap, body, { card: false, background: bg, border: line, preferredSize: fit.listSize, minimumSize: fit.listSize, gap: fit.listGap, prefix: false });
    } else if (item.layout === "evidence") {
      const left = statements.slice(0, Math.ceil(statements.length / 2)), right = statements.slice(Math.ceil(statements.length / 2));
      const colGap = 24, colWidth = (contentWidth - colGap) / 2;
      const headings = item.audience.columnHeadings ?? ["What is known", "What to learn next"];
      drawFittedText(page, headings[0], bold, contentX, contentTop, colWidth, 26, 15, 13, dark ? accent : body, { leading: 1.15, context: `Slide ${index + 1} evidence heading` });
      drawFittedText(page, headings[1], bold, contentX + colWidth + colGap, contentTop, colWidth, 26, 15, 13, dark ? accent : body, { leading: 1.15, context: `Slide ${index + 1} evidence heading` });
      drawItems(page, left, regular, contentX, contentTop + 34, colWidth, contentAvailable - 34, body, { card: false, background: bg, border: line, preferredSize: 14.5, minimumSize: 12, gap: 10, prefix: true });
      drawItems(page, right, regular, contentX + colWidth + colGap, contentTop + 34, colWidth, contentAvailable - 34, body, { card: false, background: bg, border: line, preferredSize: 14.5, minimumSize: 12, gap: 10, prefix: true });
    } else {
      const card = item.layout === "framework" || item.layout === "summary";
      drawItems(page, statements, regular, contentX, contentTop, contentWidth, contentAvailable, body, { card, background: dark ? rgb(44 / 255, 121 / 255, 109 / 255) : white, border: line, preferredSize: card ? 16 : 17, minimumSize: 12.5, gap: card ? 9 : 7, prefix: !card });
    }
    if (item.audience.prompt && item.layout !== "exercise") {
      const x = 55, width = contentWidth, height = item.layout === "summary" ? 42 : 56;
      drawTopRectangle(page, x, promptTop, width, height, dark ? ink : white, line);
      drawFittedText(page, item.audience.prompt, italic, x + 13, promptTop + 8, width - 26, height - 16, 13.5, 10.5, dark ? white : ink, { leading: 1.18, context: `Slide ${index + 1} audience prompt` });
    }
    drawFittedText(page, `${String(index + 1).padStart(2, "0")} / ${String(publicModel.slides.length).padStart(2, "0")}`, regular, 840, footerTop, 65, 14, 9, 9, dark ? accent : muted, { align: "right", leading: 1.1, context: `Slide ${index + 1} footer` });
  }
  return Buffer.from(await pdf.save());
}
