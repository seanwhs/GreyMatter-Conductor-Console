import { withApi, jsonOk } from "@/lib/api";
import { verifyTenantAuditChain } from "@/services/audit";

export const dynamic = "force-dynamic";

/** Walk the tenant's hash chain and recompute every entry hash (BR-AUD-001). */
export const GET = withApi("auditor", async ({ actor }) => {
  const result = await verifyTenantAuditChain(actor.tenantId);
  return jsonOk({
    valid: result.valid,
    events: result.events,
    brokenAtSeq: result.brokenAtSeq,
    reason: result.reason,
  });
});
