import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import { createTicket, listTickets } from "@/services/queue";

export const dynamic = "force-dynamic";

const typeSchema = z.enum([
  "customer_request",
  "fulfillment",
  "refund",
  "escalation",
  "content_delivery",
  "custom",
]);

const createSchema = z.object({
  type: typeSchema,
  title: z.string().min(1).max(300),
  description: z.string().max(8000).default(""),
  priority: z.number().int().min(1).max(9).default(5),
  payload: z.record(z.string(), z.unknown()).default({}),
  maxRetries: z.number().int().min(0).max(10).default(3),
});

export const GET = withApi("auditor", async ({ actor, req }) => {
  const url = new URL(req.url);
  const status = url.searchParams.get("status") ?? undefined;
  const type = url.searchParams.get("type") ?? undefined;
  return jsonOk({ tickets: await listTickets(actor.tenantId, { status, type }) });
});

/** Idempotent ticket creation — the durable commitment (BR-IDM-001). */
export const POST = withApi(
  "operator",
  async ({ actor, body }) => {
    const input = body as z.infer<typeof createSchema>;
    const { ticket, replayed } = await createTicket(actor, input);
    return jsonOk({ ticket, replayed }, { status: replayed ? 200 : 201 });
  },
  { parse: createSchema, idempotent: "POST /api/tickets" },
);
