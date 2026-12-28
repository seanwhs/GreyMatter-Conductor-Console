import { guarded, jsonOk } from "@/lib/api";
import { getActor } from "@/lib/auth";
import { buildJsonBundle, exportJsonBundle } from "@/services/exports";

export const dynamic = "force-dynamic";

/** Full evidence bundle as JSON (manifest + domain records + audit chain). */
export async function GET(req: Request) {
  return guarded(async () => {
    const actor = await getActor();
    if (!actor) {
      return jsonOk(
        { error: { code: "unauthenticated", message: "Sign in required." } },
        { status: 401 },
      );
    }
    const url = new URL(req.url);
    if (url.searchParams.get("download") === "true") {
      const bundle = await exportJsonBundle(actor);
      const body = JSON.stringify(bundle, null, 2);
      return new Response(body, {
        status: 200,
        headers: {
          "content-type": "application/json",
          "content-disposition": `attachment; filename="greymatter-evidence-${new Date().toISOString().slice(0, 10)}.json"`,
        },
      }) as unknown as ReturnType<typeof jsonOk>;
    }
    const bundle = await buildJsonBundle(actor.tenantId, actor.tenantName);
    return jsonOk(bundle);
  });
}
