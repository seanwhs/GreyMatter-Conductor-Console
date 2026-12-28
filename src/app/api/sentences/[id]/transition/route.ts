import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import {
  decideApproval,
  renewSentence,
  reviseSentence,
  revokeSentence,
  submitForApproval,
  getSentence,
  getSentenceApprovals,
  getSentenceVersions,
  type ScopeSpec,
} from "@/services/sentences";

export const dynamic = "force-dynamic";

const transitionSchema = z.object({
  action: z.enum(["submit", "approve", "reject", "revoke", "renew", "revise"]),
  rationale: z.string().max(2000).optional(),
  // renew
  expiresAt: z.string().datetime().optional(),
  // revise
  title: z.string().min(1).max(200).optional(),
  statement: z.string().min(1).max(4000).optional(),
  scope: z
    .object({
      domains: z.array(z.string().min(1)).min(1),
      environment: z.enum(["production", "staging", "development", "internal"]),
    })
    .optional(),
  permittedTools: z.array(z.string().min(1)).optional(),
  changeNote: z.string().max(500).optional(),
});

export const GET = withApi("auditor", async ({ actor, params }) => {
  const sentence = await getSentence(actor.tenantId, params.id);
  if (!sentence) return jsonOk({ error: { code: "not_found", message: "Sentence not found in this tenant." } }, { status: 404 });
  const [versions, approvals] = await Promise.all([
    getSentenceVersions(actor.tenantId, params.id),
    getSentenceApprovals(actor.tenantId, params.id),
  ]);
  return jsonOk({ sentence, versions, approvals });
});

export const POST = withApi(
  "operator",
  async ({ actor, body, params }) => {
    const input = body as z.infer<typeof transitionSchema>;
    switch (input.action) {
      case "submit": {
        const sentence = await submitForApproval(actor, params.id);
        return jsonOk({ sentence });
      }
      case "approve": {
        const result = await decideApproval(actor, params.id, "approved", input.rationale ?? "");
        return jsonOk({ sentence: result.sentence, chargedUnits: result.chargedUnits });
      }
      case "reject": {
        const result = await decideApproval(
          actor,
          params.id,
          "rejected",
          input.rationale ?? "Rejected without rationale.",
        );
        return jsonOk({ sentence: result.sentence, chargedUnits: result.chargedUnits });
      }
      case "revoke": {
        const sentence = await revokeSentence(actor, params.id, input.rationale ?? "Revoked by operator.");
        return jsonOk({ sentence });
      }
      case "renew": {
        if (!input.expiresAt) throw new Error("expiresAt is required for renew.");
        const sentence = await renewSentence(actor, params.id, new Date(input.expiresAt));
        return jsonOk({ sentence });
      }
      case "revise": {
        if (!input.title || !input.statement || !input.scope) {
          throw new Error("title, statement and scope are required for revise.");
        }
        const sentence = await reviseSentence(
          actor,
          params.id,
          {
            title: input.title,
            statement: input.statement,
            scope: input.scope as ScopeSpec,
            permittedTools: input.permittedTools ?? [],
          },
          input.changeNote ?? "Revised via API.",
        );
        return jsonOk({ sentence });
      }
      default:
        throw new Error("Unsupported action.");
    }
  },
  { parse: transitionSchema },
);
