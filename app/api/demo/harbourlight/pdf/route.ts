import { NextRequest, NextResponse } from "next/server";
import { buildHarbourlightRevision2AudiencePdf } from "@/lib/presentationCanonical/harbourlightAudiencePdf.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (process.env.NEXT_PUBLIC_CANONICAL_PRESENTATION_ENABLED !== "true" || request.nextUrl.searchParams.get("revision") !== "2") {
    return NextResponse.json({ error: "Not found." }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  }

  try {
    const pdf = await buildHarbourlightRevision2AudiencePdf();
    return new NextResponse(new Uint8Array(pdf), { status: 200, headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="harbourlight-fictional-audience-slides.pdf"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch {
    return NextResponse.json({ error: "The fictional audience PDF could not be created." }, { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
}
