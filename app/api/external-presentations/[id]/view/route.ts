import { NextRequest, NextResponse } from "next/server";
import { liveAccess } from "@/lib/externalPresentation.server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, context: Ctx) {
  const { id } = await context.params;
  const role = req.nextUrl.searchParams.get("role");
  if (role !== "presenter" && role !== "audience") return NextResponse.json({ error: "Access denied." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  const access = await liveAccess(req, id, role);
  if (!access) return NextResponse.json({ error: "This presentation link has expired or been revoked." }, { status: 401, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
  const snapshot = access.delivery.snapshot;
  const body = role === "presenter"
    ? { id, role, title: snapshot.title, objective: snapshot.objective, resourceType: snapshot.resourceType, slides: snapshot.audience.content.slides.map((slide: unknown, index: number) => ({ audience: slide, ...(snapshot.presenterSlides[index] || {}) })), currentSlideIndex: access.delivery.current_slide_index, stateUpdatedAt: access.delivery.state_updated_at, expiresAt: access.delivery.expires_at }
    : { id, role, presentation: snapshot.audience, currentSlideIndex: access.delivery.current_slide_index, stateUpdatedAt: access.delivery.state_updated_at, expiresAt: access.delivery.expires_at };
  return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store, max-age=0", "Referrer-Policy": "no-referrer" } });
}
