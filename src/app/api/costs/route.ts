import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import { recordCostEntry, spendSummary } from "@/services/capacity";
import { toMicros } from "@/core/capacity-engine";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  provider: z.string().min(1).max(100),
  model: z.string().max(200).default(""),
  operation: z.string().max(100).default("inference"),
  inputUnits: z.number().int().min(0).default(0),
  outputUnits: z.number().int().min(0).default(0),
  /** Amount in currency units (e.g. 1.25); stored as integer micros. */
  costAmount: z.number().nonnegative().optional(),
  /** Or provide exact integer micros directly. */
  costMicros: z.number().int().nonnegative().optional(),
  currency: z.string().length(3).default("USD"),
  ticketId: z.string().uuid().optional().nullable(),
  note: z.string().max(1000).default(""),
});

export const GET = withApi("auditor", async ({ actor }) => {
  return jsonOk(await spendSummary(actor.tenantId));
});

/** Fixed-precision spend entry (BR-CAP-004): micros are integers, never floats. */
export const POST = withApi(
  "operator",
  async ({ actor, body }) => {
    const input = body as z.infer<typeof createSchema>;
    const micros =
      input.costMicros ??
      (input.costAmount !== undefined ? toMicros(input.costAmount) : undefined);
    if (micros === undefined) {
      throw new Error("Provide costAmount or costMicros.");
    }
    const entry = await recordCostEntry(actor, { ...input, costMicros: micros });
    return jsonOk({ entry }, { status: 201 });
  },
  { parse: createSchema, idempotent: "POST /api/costs" },
);
