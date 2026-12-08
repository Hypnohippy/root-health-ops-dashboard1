import { NextRequest, NextResponse } from "next/server";
import { requireOrganisation } from "@/lib/tenantAuth";
import { prepareExternalDelivery } from "@/lib/externalPresentation.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    if (req.headers.get("origin") !== req.nextUrl.origin) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
    if (!req.headers.get("content-type")?.toLowerCase().includes("application/json")) return NextResponse.json({ error: "Invalid request." }, { status: 415 });
    const raw = await req.text();
    if (Buffer.byteLength(raw, "utf8") > 16_384) return NextResponse.json({ error: "Request is too large." }, { status: 413 });
    const body = JSON.parse(raw);
    if (body.approvedForExternalDelivery !== true) return NextResponse.json({ error: "Confirm that this presentation is approved for external delivery." }, { status: 400 });
    const tenant = await requireOrganisation(body.organisationId, true);
    if (!["owner", "admin"].includes(tenant.role.toLowerCase())) return NextResponse.json({ error: "Only an organisation owner or administrator can prepare external delivery." }, { status: 403 });
    const prepared = await prepareExternalDelivery({ organisationId: tenant.organisationId, createdBy: tenant.userId, resourceId: String(body.resourceId || ""), presenterEmail: String(body.presenterEmail || ""), expiresInDays: Number(body.expiresInDays || 7), requestUrl: req.url });
    return NextResponse.json({ delivery: prepared }, { headers: { "Cache-Control": "private, no-store, max-age=0", "Referrer-Policy": "no-referrer" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "External delivery could not be prepared.";
    const status = /sign|organisation|role|owner|admin/i.test(message) ? 403 : /too large/i.test(message) ? 413 : /active external delivery/i.test(message) ? 409 : 400;
    return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  }
}
