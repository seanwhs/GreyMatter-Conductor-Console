import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import { breakerStates, resetBreaker, queueStats, shutterStates } from "@/services/queue";

export const dynamic = "force-dynamic";

const postSchema = z.object({
  action: z.literal("reset"),
  ticketType: z.enum(["customer_request", "fulfillment", "refund", "escalation", "content_delivery", "custom"]),
});

export const GET = withApi("auditor", async ({ actor }) => {
  const [breakers, shutters, stats] = await Promise.all([
    breakerStates(actor.tenantId),
    shutterStates(actor.tenantId),
    queueStats(actor.tenantId),
  ]);
  return jsonOk({ breakers, shutters, stats });
});

export const POST = withApi(
  "operator",
  async ({ actor, body }) => {
    const input = body as z.infer<typeof postSchema>;
    const breaker = await resetBreaker(actor, input.ticketType);
    return jsonOk({ breaker });
  },
  { parse: postSchema },
);
