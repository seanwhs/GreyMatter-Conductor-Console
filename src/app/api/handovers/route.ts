import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import { listHandovers, startHandover, computeReadiness } from "@/services/handover";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  recipientName: z.string().min(1).max(200),
  recipientContact: z.string().max(300).default(""),
});

export const GET = withApi("auditor", async ({ actor }) => {
  const [handovers, readiness] = await Promise.all([
    listHandovers(actor.tenantId),
    computeReadiness(actor.tenantId),
  ]);
  return jsonOk({ handovers, readiness: readiness.readiness, evidence: readiness.evidence });
});

export const POST = withApi(
  "owner",
  async ({ actor, body }) => {
    const input = body as z.infer<typeof createSchema>;
    const handover = await startHandover(actor, input);
    return jsonOk({ handover }, { status: 201 });
  },
  { parse: createSchema, idempotent: "POST /api/handovers" },
);
