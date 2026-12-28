import { withApi, jsonOk } from "@/lib/api";
import { listDeadLetters } from "@/services/queue";

export const dynamic = "force-dynamic";

export const GET = withApi("auditor", async ({ actor, req }) => {
  const url = new URL(req.url);
  const includeRecovered = url.searchParams.get("includeRecovered") === "true";
  const rows = await listDeadLetters(actor.tenantId, includeRecovered);
  return jsonOk({ deadLetters: rows });
});
