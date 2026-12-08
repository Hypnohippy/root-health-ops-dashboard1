import "server-only";
import { deflateRawSync } from "node:zlib";
import type { CanonicalPresentation } from "./model";
import { audiencePresentation } from "./model";
import { buildCanonicalPdf, buildCanonicalPptx } from "./exporters.server";
import { buildConsultantHandover } from "./consultantHandover";
import { buildConsultantGuidePdf } from "./consultantGuide.server";

type PackageFile = { name: string; bytes: Uint8Array };
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  return table;
})();

function crc32(bytes: Uint8Array) {
  let value = 0xffffffff;
  for (const byte of bytes) value = crcTable[(value ^ byte) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

/** Minimal UTF-8 ZIP writer for fixed, server-generated package filenames. */
export function zipConsultantFiles(files: PackageFile[]) {
  const local: Buffer[] = [], central: Buffer[] = [];
  let localOffset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, "utf8"), raw = Buffer.from(file.bytes), compressed = deflateRawSync(raw, { level: 6 }), checksum = crc32(raw);
    if (name.length > 0xffff || raw.length > 0xffffffff || compressed.length > 0xffffffff || localOffset > 0xffffffff) throw new Error("Consultant handover package exceeds the supported ZIP size.");
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x0800, 6); header.writeUInt16LE(8, 8);
    header.writeUInt16LE(0, 10); header.writeUInt16LE(33, 12); header.writeUInt32LE(checksum, 14);
    header.writeUInt32LE(compressed.length, 18); header.writeUInt32LE(raw.length, 22); header.writeUInt16LE(name.length, 26); header.writeUInt16LE(0, 28);
    local.push(header, name, compressed);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6); directory.writeUInt16LE(0x0800, 8); directory.writeUInt16LE(8, 10);
    directory.writeUInt16LE(0, 12); directory.writeUInt16LE(33, 14); directory.writeUInt32LE(checksum, 16);
    directory.writeUInt32LE(compressed.length, 20); directory.writeUInt32LE(raw.length, 24); directory.writeUInt16LE(name.length, 28);
    directory.writeUInt16LE(0, 30); directory.writeUInt16LE(0, 32); directory.writeUInt16LE(0, 34); directory.writeUInt16LE(0, 36); directory.writeUInt32LE(0, 38); directory.writeUInt32LE(localOffset, 42);
    central.push(directory, name);
    localOffset += header.length + name.length + compressed.length;
  }
  const centralBytes = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBytes.length, 12); end.writeUInt32LE(localOffset, 16); end.writeUInt16LE(0, 20);
  return Buffer.concat([...local, centralBytes, end]);
}

function filenameSlug(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 56) || "root-health-intervention";
}

export async function buildCanonicalHandoverPackage(model: CanonicalPresentation, artwork: Map<number, Uint8Array>) {
  const handover = buildConsultantHandover(model);
  const slug = filenameSlug(handover.presentationTitle);
  const [pptx, audiencePdf, consultantGuide] = await Promise.all([
    buildCanonicalPptx(model, artwork),
    buildCanonicalPdf(audiencePresentation(model), artwork),
    buildConsultantGuidePdf(model),
  ]);
  const readme = [
    `${model.title} — Consultant delivery package`,
    "",
    "Read 01 before delivery. It contains private briefing and presenter guidance; do not forward it as an audience handout or screen-share it.",
    "02 is the editable widescreen PowerPoint and contains private speaker notes. Use Presenter View and share/project only the slideshow display.",
    "03 is the audience-only 16:9 slide PDF. It excludes private presenter guidance.",
    "",
    "For online delivery, Root Presenter and Audience Views synchronise in the same browser profile/device. The external consultant route is not part of this package; use these files offline unless separate authorised access has been arranged.",
    "For Google Slides, import 02 and inspect the slide layout and speaker notes before delivery; this package does not certify Google Slides rendering fidelity.",
    "",
    `Recorded timing: ${handover.plannedMinutes || "not available"} minutes${handover.timingCoherent ? " (slide totals and teaching/participation/discussion splits are coherent)." : " (review the timing warnings in 01 before delivery)."}`,
    handover.fictional ? "Fictional test material only; not for a real client session." : "Client facts are reproduced from the saved brief and are not independently verified by this package.",
  ].join("\n");
  return zipConsultantFiles([
    { name: `01-${slug}-consultant-briefing-and-guide.pdf`, bytes: consultantGuide },
    { name: `02-${slug}-editable-presentation.pptx`, bytes: pptx },
    { name: `03-${slug}-audience-only-slides.pdf`, bytes: audiencePdf },
    { name: "README-delivery-instructions.txt", bytes: Buffer.from(readme, "utf8") },
  ]);
}
