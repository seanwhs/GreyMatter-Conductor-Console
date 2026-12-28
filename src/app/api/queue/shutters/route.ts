import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import { engageShutter, shutterStates } from "@/services/queue";

export const dynamic = "force-dynamic";

const postSchema = z.object({
  ticketType: z.enum(["customer_request", "fulfillment", "refund", "escalation", "content_delivery", "custom"]),
  engaged: z.boolean(),
  reason: z.string().max(500).default(""),
});

export const GET = withApi("auditor", async ({ actor }) => {
  return jsonOk({ shutters: await shutterStates(actor.tenantId) });
});

export const POST = withApi(
  "operator",
  async ({ actor, body }) => {
    const input = body as z.infer<typeof postSchema>;
    const shutter = await engageShutter(actor, input.ticketType, input.reason, input.engaged);
    return jsonOk({ shutter });
  },
  { parse: postSchema },
);
