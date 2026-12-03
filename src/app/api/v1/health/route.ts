import { NextResponse } from "next/server";
import { app } from "@/features/container";
import { missingEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

/**
 * Health check for AppSail / load balancers. No API key needed. Lists missing setting names
 * (never values) so a misconfigured deploy is easy to diagnose.
 */
export async function GET() {
  const missing = missingEnv();
  if (missing.length) {
    return NextResponse.json({ status: "misconfigured", missingSettings: missing }, { status: 503 });
  }
  const { health } = app();
  if (!(await health.databaseReachable())) return NextResponse.json({ status: "degraded", database: "unreachable" }, { status: 503 });
  // A deploy whose database migration failed must not count as healthy.
  if ((await health.migrationsApplied()) === false) return NextResponse.json({ status: "degraded", migrations: "pending" }, { status: 503 });
  return NextResponse.json({ status: "ok" });
}
