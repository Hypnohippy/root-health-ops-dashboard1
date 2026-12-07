/** Only current-tenant and narrowly recognised legacy artwork paths are eligible for server export. */
export function extractCanonicalArtworkPath(value: unknown, organisationId: string, resourceId: string, title: string, supabaseUrl: string, source: "generated" | "uploaded" | "none") {
  if (typeof value !== "string" || !value.trim() || !organisationId || !resourceId) return null;
  try {
    const base = new URL(supabaseUrl), url = new URL(value);
    if (url.origin !== base.origin || url.search || url.hash || url.username || url.password) return null;
    const prefix = "/storage/v1/object/public/resource-library-images/";
    if (!url.pathname.startsWith(prefix)) return null;
    const parts = url.pathname.slice(prefix.length).split("/").map(part => decodeURIComponent(part));
    if (parts.some(part => !part || part === "." || part === ".." || /[\\/\0]/.test(part))) return null;
    const objectPath = parts.join("/");
    const slug = (input: string) => input.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
    const extensionOkay = /\.(?:png|jpe?g|webp)$/i.test(parts.at(-1) || "");
    if (!extensionOkay) return null;
    const scoped = objectPath.startsWith(`${organisationId}/${resourceId}/`)
      || objectPath.startsWith(`uploaded-slide-art/${slug(organisationId)}/${slug(resourceId)}/`);
    if (scoped) return objectPath;
    // Older generated artwork predates the resource ID in its path. Accept only its exact known AI path shape.
    const expectedTitle = slug(title);
    const legacyAi = source === "generated" && expectedTitle && parts.length === 4
      && parts[0] === organisationId && parts[1] === "presentations" && parts[2] === expectedTitle
      && /^[a-z0-9]+(?:-[a-z0-9]+)*-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.png$/i.test(parts[3]);
    // A resource duplicate can retain its source title's legacy artwork path.
    // Keep the path tenant-bound and the historical generated-file shape exact.
    const sameTenantLegacyAi = source === "generated" && parts.length === 4
      && parts[0] === organisationId && parts[1] === "presentations"
      && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(parts[2])
      && /^[a-z0-9]+(?:-[a-z0-9]+)*-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.png$/i.test(parts[3]);
    return legacyAi || sameTenantLegacyAi ? objectPath : null;
  } catch { return null; }
}

export function canonicalArtworkMime(path: string) {
  const lower = path.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return "";
}
