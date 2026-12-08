import { NextRequest, NextResponse } from "next/server";
import { liveAccess } from "@/lib/externalPresentation.server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, context: Ctx) {
  const { id } = await context.params;
  const access = await liveAccess(req, id, "presenter") || await liveAccess(req, id, "audience");
  if (!access) return NextResponse.json({ error: "This presentation session has expired or been revoked." }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  return NextResponse.json({ currentSlideIndex: access.delivery.current_slide_index, stateUpdatedAt: access.delivery.state_updated_at }, { headers: { "Cache-Control": "private, no-store, max-age=0", "Referrer-Policy": "no-referrer" } });
}

export async function POST(req: NextRequest, context: Ctx) {
  if (req.headers.get("origin") !== req.nextUrl.origin) return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  const { id } = await context.params;
  const access = await liveAccess(req, id, "presenter");
  if (!access) return NextResponse.json({ error: "Presenter access has expired or been revoked." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const raw = await req.text();
  if (Buffer.byteLength(raw, "utf8") > 512) return NextResponse.json({ error: "Invalid slide position." }, { status: 413 });
  let index: number;
  try { index = Number(JSON.parse(raw).currentSlideIndex); } catch { return NextResponse.json({ error: "Invalid slide position." }, { status: 400 }); }
  const total = access.delivery.snapshot?.audience?.content?.slides?.length || 0;
  if (!Number.isInteger(index) || index < 0 || index >= total) return NextResponse.json({ error: "Invalid slide position." }, { status: 400 });
  const updatedAt = new Date().toISOString();
  const { error } = await supabaseAdmin.from("external_presentation_deliveries").update({ current_slide_index: index, state_updated_at: updatedAt }).eq("id", id).eq("active", true).is("revoked_at", null).gt("expires_at", updatedAt);
  if (error) return NextResponse.json({ error: "Slide position could not be saved." }, { status: 503 });
  return NextResponse.json({ currentSlideIndex: index, stateUpdatedAt: updatedAt }, { headers: { "Cache-Control": "private, no-store" } });
}
