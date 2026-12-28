import { NextResponse } from "next/server";
import { isPglite } from "@/db";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    service: "greymatter-conductor-console",
    version: "1.0.0",
    driver: isPglite() ? "pglite" : "postgres",
    time: new Date().toISOString(),
  });
}
