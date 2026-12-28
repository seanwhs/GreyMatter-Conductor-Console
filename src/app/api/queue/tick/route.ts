import { withApi, jsonOk } from "@/lib/api";
import { processDueTickets } from "@/services/queue";

export const dynamic = "force-dynamic";

/**
 * Worker entry point. Claims due tickets and executes them with the
 * registered executor. In production a Vercel Cron job hits this endpoint;
 * `simulate=fail` forces executor failure for breaker/dead-letter drills.
 */
export const POST = withApi(
  "operator",
  async ({ actor, req }) => {
    const url = new URL(req.url);
    const simulate = url.searchParams.get("simulate"); // fail | ok | undefined
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 5), 25);
    const workerId = url.searchParams.get("worker") ?? "api-worker";

    const result = await processDueTickets(
      { tenantId: actor.tenantId },
      async (ticket) => {
        if (simulate === "fail") {
          return { ok: false, error: "Simulated failure (drill mode)." };
        }
        // Integration point: real executors dispatch the ticket operation and
        // return attributed cost. The default executor performs a no-op.
        void ticket;
        return { ok: true, costMicros: 0, costProvider: "none" };
      },
      { workerId, limit },
    );
    return jsonOk(result);
  },
);
