import { NextRequest, NextResponse } from "next/server";
import { requireOrganisation } from "@/lib/tenantAuth";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const organisationId = req.nextUrl.searchParams.get("organisationId");
    const resourceId = req.nextUrl.searchParams.get("resourceId");
    const tenant = await requireOrganisation(organisationId, false);
    if (!["owner", "admin"].includes(tenant.role.toLowerCase())) return NextResponse.json({ error: "Access denied." }, { status: 403 });
    if (!resourceId) return NextResponse.json({ error: "Select a presentation." }, { status: 400 });
    const { data, error } = await supabaseAdmin.from("external_presentation_deliveries")
      .select("id,presenter_email,expires_at,created_at")
      .eq("organisation_id", tenant.organisationId).eq("source_resource_id", resourceId).eq("active", true).is("revoked_at", null).gt("expires_at", new Date().toISOString()).maybeSingle();
    if (error) return NextResponse.json({ error: "Delivery status could not be verified." }, { status: 503 });
    return NextResponse.json({ delivery: data || null }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Delivery status could not be verified." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
}
