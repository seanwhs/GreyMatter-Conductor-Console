import { guarded } from "@/lib/api";
import { getActor } from "@/lib/auth";
import { buildZipBundle } from "@/services/exports";

export const dynamic = "force-dynamic";

/** Evidence bundle as a ZIP: manifest + JSON bundle + operational markdown. */
export async function GET() {
  return guarded(async () => {
    const actor = await getActor();
    if (!actor) {
      return new Response(JSON.stringify({ error: { code: "unauthenticated", message: "Sign in required." } }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    }
    const zip = await buildZipBundle(actor);
    return new Response(new Uint8Array(zip), {
      status: 200,
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="greymatter-evidence-${new Date().toISOString().slice(0, 10)}.zip"`,
      },
    });
  });
}
