import { withApi, jsonOk } from "@/lib/api";
import { overviewSnapshot } from "@/services/overview";

export const dynamic = "force-dynamic";

export const GET = withApi("auditor", async ({ actor }) => {
  const snapshot = await overviewSnapshot(actor.tenantId);
  return jsonOk(snapshot);
});
