import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import {
  getRunbook,
  publishRunbook,
  recordRehearsal,
  updateRunbook,
} from "@/services/handover";

export const dynamic = "force-dynamic";

const transitionSchema = z.object({
  action: z.enum(["publish", "update", "rehearse"]),
  title: z.string().min(1).max(300).optional(),
  description: z.string().max(2000).optional(),
  contentMd: z.string().min(1).max(100_000).optional(),
  checklistResults: z
    .array(z.object({ item: z.string().min(1), done: z.boolean(), note: z.string().optional() }))
    .optional(),
  notes: z.string().max(4000).optional(),
  evidence: z.record(z.string(), z.unknown()).optional(),
});

export const GET = withApi("auditor", async ({ actor, params }) => {
  const found = await getRunbook(actor.tenantId, params.id);
  if (!found) return jsonOk({ error: { code: "not_found", message: "Runbook not found in this tenant." } }, { status: 404 });
  return jsonOk(found);
});

export const POST = withApi(
  "operator",
  async ({ actor, body, params }) => {
    const input = body as z.infer<typeof transitionSchema>;
    switch (input.action) {
      case "publish": {
        const runbook = await publishRunbook(actor, params.id);
        return jsonOk({ runbook });
      }
      case "update": {
        const runbook = await updateRunbook(actor, params.id, {
          title: input.title,
          description: input.description,
          contentMd: input.contentMd,
        });
        return jsonOk({ runbook });
      }
      case "rehearse": {
        if (!input.checklistResults || input.checklistResults.length === 0) {
          throw new Error("checklistResults are required for a rehearsal.");
        }
        const result = await recordRehearsal(actor, params.id, {
          checklistResults: input.checklistResults,
          notes: input.notes,
          evidence: input.evidence,
        });
        return jsonOk({ rehearsal: result.rehearsal });
      }
      default:
        throw new Error("Unsupported action.");
    }
  },
  { parse: transitionSchema },
);
