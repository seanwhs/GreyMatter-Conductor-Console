import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import { overrideRun, getGateRun } from "@/services/gates";

export const dynamic = "force-dynamic";

const overrideSchema = z.object({ rationale: z.string().min(1).max(2000) });

export const GET = withApi("auditor", async ({ actor, params }) => {
  const found = await getGateRun(actor.tenantId, params.id);
  if (!found) return jsonOk({ error: { code: "not_found", message: "Gate run not found in this tenant." } }, { status: 404 });
  return jsonOk(found);
});

/** Override a warn verdict (fail verdicts are never overridable — BR-GAT-002). */
export const POST = withApi(
  "operator",
  async ({ actor, body, params }) => {
    const input = body as z.infer<typeof overrideSchema>;
    const run = await overrideRun(actor, params.id, input.rationale);
    return jsonOk({ run });
  },
  { parse: overrideSchema },
);
