import { revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Called by the GitHub Actions pipeline job right after it publishes new
 * stories, so cached pages refresh immediately instead of waiting out their
 * fallback revalidate window. Reuses CRON_SECRET (same trust boundary as
 * /api/cron) rather than introducing a second secret.
 */
export async function POST(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  revalidateTag("stories");
  return NextResponse.json({ ok: true });
}
