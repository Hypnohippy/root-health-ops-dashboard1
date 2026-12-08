import { NextRequest, NextResponse } from "next/server";
import { hashCapabilityToken, validCapabilityToken } from "@/lib/externalPresentation";
import { AUDIENCE_COOKIE, PRESENTER_COOKIE, secureToken } from "@/lib/externalPresentation.server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return NextResponse.json({ error: "Invitation is invalid or expired." }, { status: 403 });
    const raw = await req.text();
    if (Buffer.byteLength(raw, "utf8") > 2048) return NextResponse.json({ error: "Invitation is invalid or expired." }, { status: 400 });
    const body = JSON.parse(raw);
    const token = body.token;
    const kind = body.kind;
    if (!validCapabilityToken(token) || !["presenter", "audience"].includes(kind)) return NextResponse.json({ error: "Invitation is invalid or expired." }, { status: 400 });
    const sessionToken = secureToken();
    const capabilityType = kind === "presenter" ? "presenter_invite" : "audience_link";
    const { data, error } = await supabaseAdmin.rpc("redeem_external_presentation_capability", { p_capability_hash: hashCapabilityToken(token), p_session_hash: hashCapabilityToken(sessionToken), p_capability_type: capabilityType });
    const grant = Array.isArray(data) ? data[0] : data;
    if (error || !grant?.delivery_id || grant.access_role !== kind) return NextResponse.json({ error: "Invitation is invalid, expired, or already used." }, { status: 403, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
    const cookieName = kind === "presenter" ? PRESENTER_COOKIE : AUDIENCE_COOKIE;
    const response = NextResponse.json({ ok: true, deliveryId: grant.delivery_id, role: kind }, { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
    response.cookies.set(cookieName, sessionToken, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/api/external-presentations", expires: new Date(grant.expires_at), maxAge: Math.max(0, Math.floor((Date.parse(grant.expires_at) - Date.now()) / 1000)) });
    return response;
  } catch {
    return NextResponse.json({ error: "Invitation could not be redeemed." }, { status: 400, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  }
}
