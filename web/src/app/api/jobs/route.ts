import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDatabasePool } from "@/lib/db";
import { getJobHealth } from "@/lib/jobs";
import { logError } from "@/lib/log";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
    }
    const jobs = await getJobHealth(getDatabasePool());
    return NextResponse.json({ jobs, generatedAt: new Date().toISOString() });
  } catch (error) {
    await logError("jobs_api_failed", error);
    return NextResponse.json(
      { error: "Status operasional belum dapat dimuat." },
      { status: 503 },
    );
  }
}
