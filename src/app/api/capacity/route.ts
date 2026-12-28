import { withApi, jsonOk } from "@/lib/api";
import { capacitySnapshot, spendSummary, reviewLedgerRecent } from "@/services/capacity";

export const dynamic = "force-dynamic";

/** Today's review capacity + spend status + recent ledger entries. */
export const GET = withApi("auditor", async ({ actor }) => {
  const [capacity, spend, ledger] = await Promise.all([
    capacitySnapshot(actor.tenantId),
    spendSummary(actor.tenantId),
    reviewLedgerRecent(actor.tenantId, 25),
  ]);
  return jsonOk({ capacity, spend, ledger });
});
