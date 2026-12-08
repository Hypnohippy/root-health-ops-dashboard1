import { NextRequest, NextResponse } from "next/server";
import { requireOrganisation } from "@/lib/tenantAuth";
import { revokeExternalDelivery } from "@/lib/externalPresentation.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function DELETE(req: NextRequest, context: Ctx) {
  try {
    if (req.headers.get("origin") !== req.nextUrl.origin) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
    const { id } = await context.params;
    const tenant = await requireOrganisation(req.nextUrl.searchParams.get("organisationId"), true);
    if (!["owner", "admin"].includes(tenant.role.toLowerCase())) return NextResponse.json({ error: "Only an organisation owner or administrator can revoke external delivery." }, { status: 403 });
    const revoked = await revokeExternalDelivery(id, tenant.organisationId, tenant.userId);
    return NextResponse.json({ revoked }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "External delivery could not be revoked." }, { status: 403 });
  }
}
