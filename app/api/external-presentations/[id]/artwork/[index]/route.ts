import { NextRequest, NextResponse } from "next/server";
import { liveAccess, PRIVATE_ART_BUCKET } from "@/lib/externalPresentation.server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string; index: string }> };

export async function GET(req: NextRequest, context: Ctx) {
  const { id, index: rawIndex } = await context.params;
  const index = Number(rawIndex);
  if (!Number.isInteger(index) || index < 0 || index > 99) return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const access = (await liveAccess(req, id, "presenter")) || (await liveAccess(req, id, "audience"));
  if (!access) return new NextResponse(null, { status: 403, headers: { "Cache-Control": "no-store" } });
  const path = access.delivery.snapshot?.artworkPaths?.[String(index)];
  if (typeof path !== "string" || !path.startsWith(`${id}/`)) return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { data, error } = await supabaseAdmin.storage.from(PRIVATE_ART_BUCKET).download(path);
  if (error || !data || data.size > 10 * 1024 * 1024 || !/^image\/(png|jpeg|webp)$/i.test(data.type)) return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new NextResponse(await data.arrayBuffer(), { status: 200, headers: { "Content-Type": data.type, "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline", "Referrer-Policy": "no-referrer" } });
}
