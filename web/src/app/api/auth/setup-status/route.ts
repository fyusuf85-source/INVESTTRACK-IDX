import { NextResponse } from "next/server";
import { getOwnerStatus } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET() {
  try {
    const ownerExists = await getOwnerStatus();
    return NextResponse.json({
      setupRequired: !ownerExists,
      setupEnabled: (process.env.SETUP_TOKEN?.length ?? 0) >= 32,
    });
  } catch {
    return NextResponse.json({ status: "unavailable" }, { status: 503 });
  }
}
