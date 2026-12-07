import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { audiencePresentation } from "./model";
import { buildCanonicalPdf } from "./exporters.server";
import { HARBOURLIGHT_REVISION_2_ID, harbourlightAcceptanceRevisionModel } from "./harbourlightAcceptanceRevision";

/** Build the fictional revision's audience-only PDF from its local, allowlisted artwork. */
export async function buildHarbourlightRevision2AudiencePdf() {
  const model = harbourlightAcceptanceRevisionModel("presenter");
  if (model.source.resourceId !== HARBOURLIGHT_REVISION_2_ID || model.slides.length !== 8) {
    throw new Error("The Harbourlight acceptance fixture is not the expected eight-slide revision.");
  }

  const artwork = new Map<number, Uint8Array>();
  for (let index = 0; index < model.slides.length; index++) {
    const expectedUrl = `/demo/harbourlight-revision-2/slide-${index + 1}.webp`;
    if (model.slides[index].artwork.url !== expectedUrl) {
      throw new Error(`Harbourlight slide ${index + 1} references an unapproved PDF artwork path.`);
    }
    const imagePath = join(process.cwd(), "public", "demo", "harbourlight-revision-2", `slide-${index + 1}.webp`);
    const source = await readFile(imagePath);
    const jpeg = await sharp(source, { limitInputPixels: 30_000_000 }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
    artwork.set(index, jpeg);
  }

  return buildCanonicalPdf(audiencePresentation(model), artwork);
}
