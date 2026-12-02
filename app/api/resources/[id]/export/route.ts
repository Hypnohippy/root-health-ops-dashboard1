import { NextRequest, NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/tenantRoute.server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import {
  buildEditablePptx,
  buildSlidePdf,
  extractTenantStoragePath,
  extractLegacyGeneratedPresentationStoragePath,
  extractLegacyUploadedPresentationStoragePath,
  normalizeArtwork,
  presentationSlideExportStyle,
  resolveSlideArtworkSource,
  safePresentationFilename,
} from "@/lib/presentationExport.server";

export const runtime = "nodejs";
export const maxDuration = 60;

const STORAGE_BUCKET = "resource-library-images";
const MAX_ARTWORKS = 80;
const MAX_NORMALIZED_ARTWORK_BYTES = 32 * 1024 * 1024;

async function legacyArtworkIsReferencedOnlyByOrganisation(source: string, organisationId: string) {
  try {
    const fields = ["generated_image_url", "uploaded_image_url"] as const;
    const checks = await Promise.all(fields.flatMap((field) => {
      const filter = { slides: [{ [field]: source }] };
      return [
        supabaseAdmin.from("resource_library").select("id", { count: "exact", head: true }).contains("content", filter),
        supabaseAdmin.from("resource_library").select("id", { count: "exact", head: true }).contains("content", filter).eq("organisation_id", organisationId),
      ];
    }));
    let totalReferences = 0;
    let organisationReferences = 0;
    for (let index = 0; index < checks.length; index += 2) {
      const total = checks[index].count;
      const owned = checks[index + 1].count;
      if (checks[index].error || checks[index + 1].error
        || typeof total !== "number" || !Number.isInteger(total)
        || typeof owned !== "number" || !Number.isInteger(owned)
        || total !== owned) return false;
      totalReferences += total;
      organisationReferences += owned;
    }
    return totalReferences > 0 && totalReferences === organisationReferences;
  } catch {
    return false;
  }
}

function streamBuffer(buffer: Buffer) {
  const chunkSize = 256 * 1024;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let offset = 0; offset < buffer.byteLength; offset += chunkSize) {
        controller.enqueue(buffer.subarray(offset, Math.min(offset + chunkSize, buffer.byteLength)));
      }
      controller.close();
    },
  });
}

export const GET = withTenantRoute(async (req: NextRequest, tenant) => {
  const id = req.nextUrl.pathname.split("/").filter(Boolean).at(-2);
  const format = req.nextUrl.searchParams.get("format");
  if (!id || !["pptx", "pdf"].includes(String(format))) {
    return NextResponse.json({ error: "Choose a presentation and a supported export format." }, { status: 400 });
  }

  const { data: resource, error } = await supabaseAdmin
    .from("resource_library")
    .select("id,organisation_id,title,resource_type,content")
    .eq("id", id)
    .eq("organisation_id", tenant.organisationId)
    .maybeSingle();
  if (error || !resource) return NextResponse.json({ error: "Presentation not found." }, { status: 404 });
  if (!["presentation", "webinar_outline"].includes(String(resource.resource_type)) || !Array.isArray(resource.content?.slides) || resource.content.slides.length > MAX_ARTWORKS) {
    return NextResponse.json({ error: "This resource does not contain an exportable slide deck." }, { status: 400 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  if (!supabaseUrl) return NextResponse.json({ error: "Presentation export is temporarily unavailable." }, { status: 503 });
  const artwork: Record<number, Uint8Array> = {};
  let artworkBytes = 0;

  try {
    for (const [index, raw] of resource.content.slides.entries()) {
      const source = resolveSlideArtworkSource(raw);
      if (!source) continue;
      const exportStyle = presentationSlideExportStyle(raw, true);
      if (exportStyle.artworkMode === "none") continue;
      let path = extractTenantStoragePath(source, tenant.organisationId, resource.id, supabaseUrl);
      if (!path) {
        const legacyPath = extractLegacyGeneratedPresentationStoragePath(source, raw, resource.title, supabaseUrl)
          || extractLegacyUploadedPresentationStoragePath(source, raw, resource.title, supabaseUrl);
        if (legacyPath && await legacyArtworkIsReferencedOnlyByOrganisation(source, tenant.organisationId)) path = legacyPath;
      }
      if (!path) return NextResponse.json({ error: "A slide image is outside this organisation's resource storage." }, { status: 400 });
      const { data, error: downloadError } = await supabaseAdmin.storage.from(STORAGE_BUCKET).download(path);
      if (downloadError || !data) return NextResponse.json({ error: "Slide artwork could not be loaded for export." }, { status: 502 });
      const sourceBytes = Buffer.from(await data.arrayBuffer());
      artwork[index] = await normalizeArtwork(sourceBytes, exportStyle.direction?.focal, exportStyle.artworkMode === "panel");
      artworkBytes += artwork[index].byteLength;
      if (artworkBytes > MAX_NORMALIZED_ARTWORK_BYTES) {
        return NextResponse.json({ error: "This deck's artwork exceeds the safe export size. Reduce or remove some slide artwork and try again." }, { status: 413 });
      }
    }

    const input = { title: String(resource.title || "Root Health presentation"), content: resource.content, artwork };
    const buffer = format === "pptx" ? await buildEditablePptx(input) : await buildSlidePdf(input);
    const extension = format as "pptx" | "pdf";
    const mime = extension === "pptx"
      ? "application/vnd.openxmlformats-officedocument.presentationml.presentation"
      : "application/pdf";
    const filename = safePresentationFilename(resource.title, extension);
    return new NextResponse(streamBuffer(buffer), {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(buffer.byteLength),
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Presentation export failed. Please try again or contact your workspace administrator." }, { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
}, { write: false });
