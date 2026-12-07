import "server-only";
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import type { CanonicalPresentation } from "./model";
import { buildConsultantHandover } from "./consultantHandover";
import { wrapPdfText } from "./exporters.server";

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 48;

export async function buildConsultantGuidePdf(model: CanonicalPresentation) {
  const guide = buildConsultantHandover(model);
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const ink = rgb(23 / 255, 63 / 255, 53 / 255);
  const muted = rgb(84 / 255, 112 / 255, 103 / 255);
  const line = rgb(217 / 255, 222 / 255, 212 / 255);
  const accent = rgb(216 / 255, 120 / 255, 98 / 255);
  let page: PDFPage;
  let top = 0;
  const pages: PDFPage[] = [];
  const newPage = () => {
    page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]); pages.push(page); top = MARGIN;
    page.drawText("ROOT HEALTH LEARNING  /  CONSULTANT HANDOVER", { x: MARGIN, y: PAGE_HEIGHT - 28, size: 8, font: bold, color: muted });
    page.drawLine({ start: { x: MARGIN, y: PAGE_HEIGHT - 36 }, end: { x: PAGE_WIDTH - MARGIN, y: PAGE_HEIGHT - 36 }, thickness: 0.7, color: line });
  };
  const ensure = (height: number) => { if (top + height > PAGE_HEIGHT - 48) newPage(); };
  const draw = (text: string, font: PDFFont, size: number, color = ink, indent = 0, leading = 1.34) => {
    const width = PAGE_WIDTH - 2 * MARGIN - indent;
    for (const paragraph of String(text || "").replace(/\r/g, "").split("\n")) {
      const lines = wrapPdfText(paragraph, font, size, width);
      for (const row of lines) {
        ensure(size * leading + 3);
        page.drawText(row, { x: MARGIN + indent, y: PAGE_HEIGHT - top - size, size, font, color });
        top += size * leading;
      }
      top += size * 0.45;
    }
  };
  const heading = (value: string, level: 1 | 2 = 1) => {
    top += level === 1 ? 12 : 7;
    ensure(level === 1 ? 35 : 25);
    draw(value, bold, level === 1 ? 17 : 12, level === 1 ? ink : muted, 0, 1.25);
  };
  const field = (label: string, value: string, options: { italic?: boolean; notice?: boolean } = {}) => {
    draw(label, bold, 9, options.notice ? accent : muted, 0, 1.2);
    draw(value || "Not recorded in the saved commission; confirm before delivery.", options.italic ? italic : regular, 10, ink, 0, 1.34);
  };

  newPage();
  draw("CONSULTANT BRIEFING & DELIVERY GUIDE", bold, 10, accent, 0, 1.2); top += 12;
  draw(guide.title, bold, 25, ink, 0, 1.14);
  draw(guide.presentationTitle, italic, 12, muted, 0, 1.25);
  draw("Private presenter material. Share the separate Audience PDF with participants; do not project or screen-share this guide.", italic, 10, muted);
  field("Record status", guide.sourceStatus, { notice: guide.warnings.length > 0 });
  if (guide.fictional) field("Fictional example", `${guide.employerName || "This commissioning record"} and its scenario information are fictional test material; they are not real client or employee evidence.`, { notice: true });

  heading("1. Client and intervention briefing");
  field("Consultant-approved employer context", guide.context);
  field("Why this intervention was selected", guide.selectionRationale);
  field("Evidence status", guide.evidenceStatus);
  field("Recorded evidence context", guide.evidenceContext);
  field("Audience", guide.audience);
  field("Audience knowledge level", guide.audienceKnowledge);
  field("Learning objectives", guide.objectives.map((item, index) => `${index + 1}. ${item}`).join("\n") || "Not recorded.");
  field("Intended outcomes", guide.intendedOutcomes);
  heading("Limitations and professional boundaries", 2);
  for (const item of guide.limitations) draw(`- ${item}`, regular, 9.5, ink, 8);

  heading("2. Delivery details");
  field("Duration", `${guide.duration}${guide.plannedMinutes ? ` · recorded slide plan totals ${guide.plannedMinutes} minutes` : ""}`, { notice: !guide.timingCoherent });
  field("Delivery format", guide.deliveryFormat);
  field("Equipment and materials", guide.equipment);
  if (guide.warnings.length) {
    heading("Items to confirm before delivery", 2);
    for (const warning of guide.warnings) draw(`- ${warning}`, regular, 9.5, accent, 8);
  }

  heading("3. Preparation checklist");
  for (const item of guide.preparation) draw(`- ${item}`, regular, 9.5, ink, 8);
  if (guide.objectives.length) {
    heading("4. Session run sheet");
    guide.slides.forEach(slide => {
      heading(`Slide ${slide.number} · ${slide.title} · ${slide.timing.total || "Time unconfirmed"} min`, 2);
      draw(`Teaching ${slide.timing.teaching} min · Participation ${slide.timing.participation} min · Discussion ${slide.timing.discussion} min`, italic, 9, muted);
      draw(slide.objective, regular, 9.5);
    });
  }

  heading("5. Private presenter guidance");
  draw("The sections below contain complete presenter scripts and facilitation guidance. They are not audience materials.", italic, 9.5, accent);
  for (const slide of guide.slides) {
    heading(`Slide ${slide.number} · ${slide.title}`, 2);
    draw(`Timing: ${slide.timing.total} min total; ${slide.timing.teaching} min teaching; ${slide.timing.participation} min participation; ${slide.timing.discussion} min discussion.`, bold, 9.5);
    if (!slide.guidance.length) { draw("No private guidance is recorded for this slide. Do not treat it as ready to deliver.", regular, 9.5, accent); continue; }
    for (const section of slide.guidance) {
      const labelled = section.title === "Workplace examples" ? `${section.title} (illustrative, not observed events)` : section.title;
      heading(labelled, 2);
      draw(section.content, regular, 9.2);
    }
  }

  heading("6. Delivery instructions");
  draw("Online: open Root Presenter View privately and launch the separate Audience View in the same browser. Share only the Audience window; keep the Presenter window and this guide on the private screen. Same-browser sync requires both views to remain in the same browser profile/device.", regular, 9.5);
  draw("Offline: open the editable PowerPoint and use PowerPoint Presenter View. Keep speaker notes on the presenter display and show the slideshow display to participants. The audience PDF is suitable for audience viewing or distribution and contains no private guidance.", regular, 9.5);
  draw("Google Slides: import the supplied PPTX and check the slide layout and speaker notes in Presenter View before the client session. The package includes the PPTX for import; this export does not certify a specific Google Slides rendering.", regular, 9.5);

  pages.forEach((current, index) => {
    current.drawText(`${index + 1} / ${pages.length}`, { x: PAGE_WIDTH - MARGIN - 40, y: 22, size: 8, font: regular, color: muted });
  });
  return Buffer.from(await pdf.save());
}
