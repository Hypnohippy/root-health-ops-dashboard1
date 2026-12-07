import { NextRequest, NextResponse } from "next/server";
import { createCapabilityToken, hashCapabilityToken } from "@/lib/externalPresentation";
import { externalDeliveryOrigin, liveAccess } from "@/lib/externalPresentation.server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, context: Ctx) {
  if (req.headers.get("origin") !== req.nextUrl.origin) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  const { id } = await context.params;
  const access = await liveAccess(req, id, "presenter");
  if (!access) return NextResponse.json({ error: "Presenter access is unavailable." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  let base: string;
  try { base = externalDeliveryOrigin(req.url); }
  catch { return NextResponse.json({ error: "External delivery base URL is not configured." }, { status: 503, headers: { "Cache-Control": "no-store" } }); }
  const token = createCapabilityToken();
  const expiresAt = access.delivery.expires_at;
  const { error } = await supabaseAdmin.from("external_presentation_capabilities").insert({ delivery_id: id, token_hash: hashCapabilityToken(token), capability_type: "audience_link", expires_at: expiresAt });
  if (error) return NextResponse.json({ error: "Audience access could not be prepared." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ url: `${base}/external-presentations/redeem#kind=audience&token=${encodeURIComponent(token)}`, expiresAt }, { headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}
