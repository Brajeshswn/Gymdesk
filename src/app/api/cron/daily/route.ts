import { runAllGyms } from "@/lib/services/automation";

// Vercel Cron calls this once a day (see vercel.json) with "Authorization: Bearer $CRON_SECRET".
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const result = await runAllGyms();
  return Response.json(result);
}
