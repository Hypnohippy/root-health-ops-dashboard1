import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { withTenantRoute } from "@/lib/tenantRoute.server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { adaptOpsResource, audiencePresentation } from "@/lib/presentationCanonical/model";
import { buildCanonicalPdf, buildCanonicalPptx } from "@/lib/presentationCanonical/exporters.server";
import { buildCanonicalHandoverPackage } from "@/lib/presentationCanonical/handoverPackage.server";
import { buildEmployerProposalPdf } from "@/lib/presentationCanonical/employerProposal.server";
import { buildEmployerProposal } from "@/lib/presentationCanonical/employerProposal";
import { canonicalArtworkMime, extractCanonicalArtworkPath } from "@/lib/presentationCanonical/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STORAGE_BUCKET = "resource-library-images";
const MAX_ARTWORK_BYTES = 12 * 1024 * 1024;

function filename(value: unknown) {
  const slug = String(value || "presentation").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 72) || "presentation";
  return slug;
}

export const GET = withTenantRoute(async function GET(req: NextRequest, tenant) {
  if (process.env.NEXT_PUBLIC_CANONICAL_PRESENTATION_ENABLED !== "true") return NextResponse.json({ error: "Not found." }, { status: 404 });
  const format = req.nextUrl.searchParams.get("format");
  if (format !== "pptx" && format !== "pdf" && format !== "package" && format !== "employer-proposal") return NextResponse.json({ error: "Choose employer proposal, PowerPoint, audience PDF or consultant handover package." }, { status: 400 });

  const resourceId = req.nextUrl.pathname.split("/").filter(Boolean).at(-2) || "";
  if (!resourceId || resourceId.length > 120) return NextResponse.json({ error: "Presentation not found." }, { status: 404 });
  const { data: resource, error } = await supabaseAdmin.from("resource_library").select("*").eq("id", resourceId).eq("organisation_id", tenant.organisationId).maybeSingle();
  if (error || !resource || resource.resource_type !== "presentation") return NextResponse.json({ error: "Presentation not found." }, { status: 404 });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const model = adaptOpsResource(resource);
  if (format === "package" && !model.source.brief.consultantShareApproved) {
    return NextResponse.json({ error: "Confirm consultant sharing approval for the saved context before creating this handover." }, { status: 400 });
  }
  const artwork = new Map<number, Uint8Array>();
  for (let index = 0; format !== "employer-proposal" && index < model.slides.length; index++) {
    const item = model.slides[index];
    if (!item.artwork.url) continue;
    const path = extractCanonicalArtworkPath(item.artwork.url, tenant.organisationId, resourceId, model.title, supabaseUrl, item.artwork.source);
    if (!path) return NextResponse.json({ error: "A slide image is outside this organisation's resource storage." }, { status: 400 });
    const mime = canonicalArtworkMime(path);
    if (!mime) return NextResponse.json({ error: "A slide image format is not supported for export." }, { status: 400 });
    const { data: file, error: downloadError } = await supabaseAdmin.storage.from(STORAGE_BUCKET).download(path);
    if (downloadError || !file || file.size > MAX_ARTWORK_BYTES) return NextResponse.json({ error: "A slide image could not be loaded for export." }, { status: 400 });
    const input = Buffer.from(await file.arrayBuffer());
    try { artwork.set(index, await sharp(input, { limitInputPixels: 30_000_000 }).png().toBuffer()); }
    catch { return NextResponse.json({ error: "A slide image could not be processed for export." }, { status: 400 }); }
  }

  try {
    const bytes = format === "package" ? await buildCanonicalHandoverPackage(model, artwork) : format === "pptx" ? await buildCanonicalPptx(model, artwork) : format === "employer-proposal" ? await buildEmployerProposalPdf(model) : await buildCanonicalPdf(audiencePresentation(model), artwork);
    const ext = format === "package" ? "zip" : format === "employer-proposal" ? "pdf" : format;
    const contentType = format === "package" ? "application/zip" : format === "pptx" ? "application/vnd.openxmlformats-officedocument.presentationml.presentation" : "application/pdf";
    const safeName = format === "employer-proposal" ? filename(buildEmployerProposal(model).title) : filename(model.source.brief.employerName ? `${model.source.brief.employerName}-${model.source.brief.interventionName || model.title}` : model.title);
    return new NextResponse(new Uint8Array(bytes), { status: 200, headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${safeName}.${ext}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (cause) {
    if (process.env.NODE_ENV === "development") {
      const message = cause instanceof Error ? cause.message : "unknown";
      const area = message.match(/^(Slide \d+ [a-z ]+) does not fit/i)?.[1] || null;
      const category = message.includes("exercise content exceeds") ? "exercise-layout-fit" :
        message.includes("does not fit its") ? "text-layout-fit" :
        message.includes("content exceeds the available") ? "slide-content-fit" : "export-generation";
      console.error("[canonical-export] local failure", { format, category, area });
    }
    return NextResponse.json({ error: "The presentation export could not be created." }, { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
}, { write: false });
