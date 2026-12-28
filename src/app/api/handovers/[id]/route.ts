import { withApi, jsonOk } from "@/lib/api";
import { completeHandover, listHandovers } from "@/services/handover";

export const dynamic = "force-dynamic";

export const GET = withApi("auditor", async ({ actor }) => {
  return jsonOk({ handovers: await listHandovers(actor.tenantId) });
});

/** Complete a handover — blocked unless ALL readiness criteria are satisfied. */
export const POST = withApi("owner", async ({ actor, params }) => {
  const handover = await completeHandover(actor, params.id);
  return jsonOk({ handover });
});
