import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { buildExternalSnapshot, createCapabilityToken, hashCapabilityToken, isDeliveryActive, ownedArtworkPath, type ExternalSnapshot } from "@/lib/externalPresentation";

export const PRIVATE_ART_BUCKET = "external-presentation-art";
export const PRESENTER_COOKIE = "root_external_presenter";
export const AUDIENCE_COOKIE = "root_external_audience";

export type ExternalDeliveryRecord = {
  id: string;
  organisation_id: string;
  source_resource_id: string;
  snapshot: ExternalSnapshot;
  expires_at: string;
  revoked_at: string | null;
  active: boolean;
  current_slide_index: number;
  state_updated_at: string;
};

export type LiveAccess = {
  delivery: ExternalDeliveryRecord;
  role: "presenter" | "audience";
  sessionId: string;
};

export function secureToken() { return randomBytes(32).toString("base64url"); }

export async function liveAccess(req: Request, deliveryId: string, role?: "presenter" | "audience"): Promise<LiveAccess | null> {
  const cookie = req.headers.get("cookie") || "";
  const name = role === "audience" ? AUDIENCE_COOKIE : PRESENTER_COOKIE;
  const raw = cookie.split(";").map(s => s.trim()).find(s => s.startsWith(`${name}=`))?.slice(name.length + 1);
  if (!raw || raw.length > 100) return null;
  let cookieToken = "";
  try { cookieToken = decodeURIComponent(raw); } catch { return null; }
  const tokenHash = hashCapabilityToken(cookieToken);
  const { data: session, error } = await supabaseAdmin.from("external_presentation_sessions")
    .select("id,delivery_id,access_role,expires_at,revoked_at")
    .eq("token_hash", tokenHash).eq("delivery_id", deliveryId).is("revoked_at", null).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (error || !session || session.delivery_id !== deliveryId || (role && session.access_role !== role)) return null;
  const accessRole = session.access_role === "presenter" ? "presenter" : session.access_role === "audience" ? "audience" : null;
  if (!accessRole) return null;
  const { data: delivery, error: deliveryError } = await supabaseAdmin.from("external_presentation_deliveries")
    .select("id,organisation_id,source_resource_id,snapshot,expires_at,revoked_at,active,current_slide_index,state_updated_at")
    .eq("id", deliveryId).eq("active", true).is("revoked_at", null).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (deliveryError || !delivery || delivery.id !== deliveryId || !isDeliveryActive(delivery)) return null;
  return { delivery, role: accessRole, sessionId: session.id };
}

export function externalDeliveryOrigin(requestUrl: string) {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const origin = configured ? new URL(configured).origin : new URL(requestUrl).origin;
  if (process.env.NODE_ENV === "production" && !configured) throw new Error("External delivery base URL is not configured.");
  const url = new URL(origin);
  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") throw new Error("External delivery requires HTTPS.");
  return url.origin;
}

export async function prepareExternalDelivery(input: {
  organisationId: string;
  createdBy: string;
  resourceId: string;
  presenterEmail: string;
  expiresInDays: number;
  requestUrl: string;
}) {
  const email = input.presenterEmail.trim().toLowerCase();
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter the presenter's invitation email address.");
  if (!Number.isInteger(input.expiresInDays) || input.expiresInDays < 1 || input.expiresInDays > 30) throw new Error("External delivery expiry must be between 1 and 30 days.");
  const base = externalDeliveryOrigin(input.requestUrl);
  const { data: resource, error: readError } = await supabaseAdmin.from("resource_library")
    .select("id,organisation_id,title,resource_type,content,created_at,updated_at")
    .eq("id", input.resourceId).eq("organisation_id", input.organisationId).maybeSingle();
  if (readError || !resource) throw new Error("Presentation was not found for this organisation.");
  const content = resource.content && typeof resource.content === "object" ? resource.content : {};
  const slides = Array.isArray(content.slides) ? content.slides : [];
  if (!slides.length || slides.length > 100) throw new Error("Choose a presentation with between 1 and 100 slides.");
  if (Buffer.byteLength(JSON.stringify(content), "utf8") > 2 * 1024 * 1024) throw new Error("Presentation content is too large for external delivery.");
  const { data: existing, error: existingError } = await supabaseAdmin.from("external_presentation_deliveries")
    .select("id").eq("organisation_id", input.organisationId).eq("source_resource_id", input.resourceId).eq("active", true).is("revoked_at", null).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (existingError) throw new Error("Existing delivery status could not be verified.");
  if (existing) throw new Error("This presentation already has an active external delivery. Revoke or allow it to expire before preparing another.");
  const { error: expireError } = await supabaseAdmin.from("external_presentation_deliveries").update({ active: false }).eq("organisation_id", input.organisationId).eq("source_resource_id", input.resourceId).eq("active", true).is("revoked_at", null).lte("expires_at", new Date().toISOString());
  if (expireError) throw new Error("Expired delivery state could not be closed safely.");
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  if (!supabaseUrl) throw new Error("Presentation storage is not configured.");
  const deliveryId = randomUUID();
  const copied: string[] = [];
  let totalArtworkBytes = 0;
  try {
    const copiedPaths: Record<string, string> = {};
    for (let index = 0; index < slides.length; index++) {
      const slide = slides[index] && typeof slides[index] === "object" ? slides[index] as Record<string, unknown> : {};
      const active = slide.active_image_source;
      const selected = active === "upload" ? slide.uploaded_image_url : slide.generated_image_url || slide.uploaded_image_url;
      if (!selected) continue;
      const sourcePath = ownedArtworkPath(selected, supabaseUrl, input.organisationId, input.resourceId);
      if (!sourcePath) throw new Error("A slide uses artwork outside this presentation’s approved organisation storage.");
      const { data: source, error: downloadError } = await supabaseAdmin.storage.from("resource-library-images").download(sourcePath);
      if (downloadError || !source) throw new Error("Approved slide artwork could not be copied.");
      const mime = (source.type || "image/png").toLowerCase();
      if (!/^image\/(png|jpeg|webp)$/.test(mime) || source.size > 10 * 1024 * 1024) throw new Error("Approved slide artwork has an unsupported type or size.");
      totalArtworkBytes += source.size;
      if (totalArtworkBytes > 50 * 1024 * 1024) throw new Error("Total slide artwork exceeds the 50MB delivery limit.");
      const ext = mime === "image/jpeg" ? "jpg" : mime.split("/")[1];
      const destination = `${deliveryId}/${index}.${ext}`;
      const { error: uploadError } = await supabaseAdmin.storage.from(PRIVATE_ART_BUCKET).upload(destination, Buffer.from(await source.arrayBuffer()), { contentType: mime, upsert: false, cacheControl: "3600" });
      if (uploadError) throw new Error("Frozen slide artwork could not be stored.");
      copiedPaths[String(index)] = destination;
      copied.push(destination);
    }
    const snapshot = buildExternalSnapshot({ resource, organisationId: input.organisationId, supabaseUrl, deliveryId, artworkPaths: copiedPaths });
    if (Buffer.byteLength(JSON.stringify(snapshot), "utf8") > 2 * 1024 * 1024) throw new Error("Presentation is too large for external delivery.");
    const expiresAt = new Date(Date.now() + input.expiresInDays * 86400000).toISOString();
    const { error: insertError } = await supabaseAdmin.from("external_presentation_deliveries").insert({ id: deliveryId, organisation_id: input.organisationId, source_resource_id: input.resourceId, created_by: input.createdBy, presenter_email: email, snapshot, expires_at: expiresAt });
    if (insertError) throw new Error("A delivery could not be prepared. Check for an existing active session and retry only after reviewing its status.");
    const presenterToken = createCapabilityToken();
    const audienceToken = createCapabilityToken();
    const capabilities = [
      { delivery_id: deliveryId, token_hash: hashCapabilityToken(presenterToken), capability_type: "presenter_invite", expires_at: expiresAt },
      { delivery_id: deliveryId, token_hash: hashCapabilityToken(audienceToken), capability_type: "audience_link", expires_at: expiresAt },
    ];
    const { error: capError } = await supabaseAdmin.from("external_presentation_capabilities").insert(capabilities);
    if (capError) {
      await supabaseAdmin.from("external_presentation_deliveries").update({ active: false, revoked_at: new Date().toISOString() }).eq("id", deliveryId);
      throw new Error("Delivery links could not be prepared.");
    }
    return {
      deliveryId, expiresAt, presenterEmail: email,
      presenterLink: `${base}/external-presentations/redeem#kind=presenter&token=${encodeURIComponent(presenterToken)}`,
      audienceLink: `${base}/external-presentations/redeem#kind=audience&token=${encodeURIComponent(audienceToken)}`,
      emailDelivery: "not_configured",
    };
  } catch (error) {
    if (copied.length) await supabaseAdmin.storage.from(PRIVATE_ART_BUCKET).remove(copied).catch(() => undefined);
    throw error;
  }
}

/** Issue a fresh one-time presenter capability for an active delivery only
 * after an earlier presenter invitation was redeemed. Existing audience
 * links, delivery state, and any still-valid presenter session are preserved.
 */
export async function issueReplacementPresenterInvitation(input: {
  deliveryId: string;
  organisationId: string;
  requestUrl: string;
}) {
  const now = new Date().toISOString();
  const { data: delivery, error: deliveryError } = await supabaseAdmin.from("external_presentation_deliveries")
    .select("id,presenter_email,expires_at")
    .eq("id", input.deliveryId).eq("organisation_id", input.organisationId)
    .eq("active", true).is("revoked_at", null).gt("expires_at", now).maybeSingle();
  if (deliveryError) throw new Error("Active presentation access could not be verified.");
  if (!delivery) throw new Error("This presentation is no longer active.");

  const { data: invitations, error: invitationError } = await supabaseAdmin.from("external_presentation_capabilities")
    .select("redeemed_at,expires_at")
    .eq("delivery_id", input.deliveryId).eq("capability_type", "presenter_invite").is("revoked_at", null);
  if (invitationError) throw new Error("Presenter invitation status could not be verified.");
  const rows = Array.isArray(invitations) ? invitations : [];
  const hasPendingInvitation = rows.some(row => !row.redeemed_at && Date.parse(row.expires_at) > Date.now());
  if (hasPendingInvitation) throw new Error("A single-use presenter invitation is already available.");
  if (!rows.some(row => Boolean(row.redeemed_at))) throw new Error("A replacement is available only after the original invitation has been redeemed.");

  const token = createCapabilityToken();
  const { error: insertError } = await supabaseAdmin.from("external_presentation_capabilities").insert({
    delivery_id: input.deliveryId,
    token_hash: hashCapabilityToken(token),
    capability_type: "presenter_invite",
    expires_at: delivery.expires_at,
  });
  // The migration's partial unique index makes simultaneous owner requests
  // atomic: only one unredeemed presenter invitation can exist per delivery.
  if (insertError?.code === "23505") throw new Error("A single-use presenter invitation is already available.");
  if (insertError) throw new Error("Replacement presenter invitation could not be created.");

  const base = externalDeliveryOrigin(input.requestUrl);
  return {
    presenterEmail: delivery.presenter_email,
    expiresAt: delivery.expires_at,
    presenterLink: `${base}/external-presentations/redeem#kind=presenter&token=${encodeURIComponent(token)}`,
  };
}

export async function revokeExternalDelivery(deliveryId: string, organisationId: string, actorId: string) {
  const { data: row, error } = await supabaseAdmin.from("external_presentation_deliveries")
    .select("id,snapshot").eq("id", deliveryId).eq("organisation_id", organisationId).eq("active", true).is("revoked_at", null).maybeSingle();
  if (error || !row) return false;
  const { error: revokeError } = await supabaseAdmin.from("external_presentation_deliveries").update({ active: false, revoked_at: new Date().toISOString(), revoked_by: actorId }).eq("id", deliveryId).eq("organisation_id", organisationId);
  if (revokeError) throw new Error("Delivery access could not be revoked.");
  await supabaseAdmin.from("external_presentation_capabilities").update({ revoked_at: new Date().toISOString() }).eq("delivery_id", deliveryId).is("revoked_at", null);
  await supabaseAdmin.from("external_presentation_sessions").update({ revoked_at: new Date().toISOString() }).eq("delivery_id", deliveryId).is("revoked_at", null);
  const paths = Object.values((row.snapshot?.artworkPaths || {}) as Record<string, string>);
  if (paths.length) await supabaseAdmin.storage.from(PRIVATE_ART_BUCKET).remove(paths);
  return true;
}
