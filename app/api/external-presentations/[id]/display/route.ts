import { NextRequest, NextResponse } from "next/server";
import { liveAccess } from "@/lib/externalPresentation.server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, context: Ctx) {
  const { id } = await context.params;
  const access = await liveAccess(req, id, "presenter");
  if (!access) return NextResponse.json({ error: "Presenter display access has expired or been revoked." }, { status: 401, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
  return NextResponse.json({
    id,
    role: "display",
    presentation: access.delivery.snapshot.audience,
    currentSlideIndex: access.delivery.current_slide_index,
    stateUpdatedAt: access.delivery.state_updated_at,
    expiresAt: access.delivery.expires_at,
  }, { headers: { "Cache-Control": "private, no-store, max-age=0", "Referrer-Policy": "no-referrer" } });
}
