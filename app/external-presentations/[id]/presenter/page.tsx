import ExternalPlayer from "../../ExternalPlayer";
export const dynamic = "force-dynamic";
export default async function ExternalPresenterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ExternalPlayer id={id} role="presenter" />;
}
