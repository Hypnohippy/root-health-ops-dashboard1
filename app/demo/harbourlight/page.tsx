import { notFound } from "next/navigation";
import CanonicalPlayer from "@/app/dashboard/resources/canonical/[id]/CanonicalPlayer";
import { HARBOURLIGHT_DEMO_RESOURCE_ID, harbourlightDemoModel } from "@/lib/presentationCanonical/harbourlightDemo";

export const dynamic = "force-dynamic";

export default async function HarbourlightPreviewPage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  if (process.env.NEXT_PUBLIC_CANONICAL_PRESENTATION_ENABLED !== "true") notFound();
  const query = await searchParams;
  const view = query.view === "audience" ? "audience" : "presenter";
  return <CanonicalPlayer
    initialView={view}
    demoModel={harbourlightDemoModel(view)}
    fictionalDemo
    resourceIdOverride={HARBOURLIGHT_DEMO_RESOURCE_ID}
    audienceHref="/demo/harbourlight?view=audience"
  />;
}
