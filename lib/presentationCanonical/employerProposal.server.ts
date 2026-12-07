import "server-only";
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import type { CanonicalPresentation } from "./model";
import { buildEmployerProposal } from "./employerProposal";
import { wrapPdfText } from "./exporters.server";

const WIDTH = 595.28, HEIGHT = 841.89, MARGIN = 48;

/** Employer-facing, allowlisted proposal. It intentionally does not render private notes or raw brief fields. */
export async function buildEmployerProposalPdf(model: CanonicalPresentation) {
  const proposal = buildEmployerProposal(model), pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold), italic = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const ink = rgb(23 / 255, 63 / 255, 53 / 255), muted = rgb(84 / 255, 112 / 255, 103 / 255), accent = rgb(216 / 255, 120 / 255, 98 / 255), line = rgb(217 / 255, 222 / 255, 212 / 255), paper = rgb(246 / 255, 244 / 255, 237 / 255);
  let page: PDFPage, top = 0;
  const newPage = () => {
    page = pdf.addPage([WIDTH, HEIGHT]); top = MARGIN;
    page.drawRectangle({ x: 0, y: HEIGHT - 78, width: WIDTH, height: 78, color: ink });
    page.drawText("ROOT HEALTH LEARNING  /  EMPLOYER PROPOSAL", { x: MARGIN, y: HEIGHT - 36, size: 8, font: bold, color: paper });
    page.drawLine({ start: { x: MARGIN, y: HEIGHT - 48 }, end: { x: WIDTH - MARGIN, y: HEIGHT - 48 }, thickness: 0.65, color: accent });
    top = 100;
  };
  const ensure = (height: number) => { if (top + height > HEIGHT - 55) newPage(); };
  const draw = (value: string, font: PDFFont, size: number, color = ink, leading = 1.34) => {
    for (const paragraph of String(value || "").replace(/\r/g, "").split("\n")) {
      for (const row of wrapPdfText(paragraph, font, size, WIDTH - 2 * MARGIN)) {
        ensure(size * leading + 4);
        page.drawText(row, { x: MARGIN, y: HEIGHT - top - size, size, font, color });
        top += size * leading;
      }
      top += size * 0.4;
    }
  };
  const heading = (value: string) => { top += 10; ensure(24); draw(value, bold, 12, muted, 1.2); };
  const field = (label: string, value: string) => { draw(label.toUpperCase(), bold, 8.5, muted, 1.2); draw(value || "Not confirmed in the saved commissioning brief; confirm before external issue.", regular, 10.5, ink, 1.35); };

  newPage();
  draw(proposal.title, bold, 23, ink, 1.14);
  if (!proposal.nameConfirmed) draw("DRAFT — the commissioning organisation name has not been confirmed. Add the verified name before sending externally.", bold, 9, accent, 1.3);
  draw(proposal.presentationTitle, italic, 12, muted, 1.25);
  page!.drawLine({ start: { x: MARGIN, y: HEIGHT - top - 4 }, end: { x: WIDTH - MARGIN, y: HEIGHT - top - 4 }, thickness: 1, color: line }); top += 14;

  heading("Commissioned intervention"); field("Intervention", proposal.intervention);
  field("Employer-approved context", proposal.context);
  field("Audience", proposal.audience);
  heading("Purpose and intended outcomes");
  proposal.objectives.forEach((objective, index) => draw(`${index + 1}. ${objective}`, regular, 10.5));
  field("Intended outcomes", proposal.intendedOutcomes);
  draw(proposal.limitation, italic, 9, muted, 1.3);
  heading("Format and delivery");
  field("Duration", proposal.duration);
  field("Delivery format", proposal.deliveryFormat);
  field("Delivery arrangements", proposal.deliveryArrangements);
  const pages = pdf.getPages();
  pages.forEach((current, index) => current.drawText(`${index + 1} / ${pages.length}`, { x: WIDTH - MARGIN - 32, y: 24, size: 8, font: regular, color: muted }));
  return Buffer.from(await pdf.save());
}
