import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import { getSettings, updateSettings } from "@/services/settings";

export const dynamic = "force-dynamic";

const putSchema = z.object({
  capacityBudgetUnits: z.number().int().min(1).max(10_000).optional(),
  capacityWarnThreshold: z.number().int().min(1).max(10_000).optional(),
  spendDailyCeilingMicros: z.number().int().min(0).max(1e15).optional(),
  spendWarnRatio: z.number().min(0).max(1).optional(),
  reviewUnits: z.record(z.string(), z.number().int().min(0).max(1000)).optional(),
  handoverSettingsDocumented: z.boolean().optional(),
});

export const GET = withApi("auditor", async ({ actor }) => {
  return jsonOk(await getSettings(actor.tenantId));
});

export const PUT = withApi(
  "operator",
  async ({ actor, body }) => {
    const patch = body as z.infer<typeof putSchema>;
    const next = await updateSettings(actor, patch);
    return jsonOk(next);
  },
  { parse: putSchema },
);
