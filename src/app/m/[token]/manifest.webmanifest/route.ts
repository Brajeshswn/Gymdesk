export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return Response.json({
    name: "My gym membership", short_name: "My gym", start_url: `/m/${token}`, scope: `/m/${token}`, display: "standalone",
    background_color: "#ffffff", theme_color: "#0b0c0c", icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  }, { headers: { "Content-Type": "application/manifest+json" } });
}
