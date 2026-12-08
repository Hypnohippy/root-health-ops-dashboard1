import { notFound } from "next/navigation";
import CanonicalPlayer from "./CanonicalPlayer";
import { HARBOURLIGHT_DEMO_RESOURCE_ID, harbourlightDemoModel } from "@/lib/presentationCanonical/harbourlightDemo";

export const dynamic = "force-dynamic";

export default async function CanonicalPresentationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string | string[] }> }) {
  if (process.env.NEXT_PUBLIC_CANONICAL_PRESENTATION_ENABLED !== "true") notFound();
  const [route, query] = await Promise.all([params, searchParams]);
  const initialView = query.view === "audience" ? "audience" : "presenter";
  if (route.id === HARBOURLIGHT_DEMO_RESOURCE_ID) {
    const demoModel = harbourlightDemoModel(initialView);
    return <CanonicalPlayer initialView={initialView} demoModel={demoModel} fictionalDemo />;
  }
  return <CanonicalPlayer initialView={initialView} />;
}
