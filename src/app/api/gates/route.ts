import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import { createGate, listGates } from "@/services/gates";

export const dynamic = "force-dynamic";

const checkTypeSchema = z.enum([
  "tests_pass",
  "build_succeeds",
  "audit_chain_intact",
  "budget_within_ceiling",
  "review_capacity_available",
  "knowledge_current",
]);

const createSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(2000).default(""),
  checks: z
    .array(
      z.object({
        type: checkTypeSchema,
        warnThreshold: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
        failThreshold: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
      }),
    )
    .min(1),
});

export const GET = withApi("auditor", async ({ actor }) => {
  return jsonOk({ gates: await listGates(actor.tenantId) });
});

export const POST = withApi(
  "operator",
  async ({ actor, body }) => {
    const input = body as z.infer<typeof createSchema>;
    const gate = await createGate(actor, input);
    return jsonOk({ gate }, { status: 201 });
  },
  { parse: createSchema, idempotent: "POST /api/gates" },
);
