import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import {
  authorizeReservedActionRequest,
  denyReservedActionRequest,
  executeReservedAction,
} from "@/services/reserved";

export const dynamic = "force-dynamic";

const transitionSchema = z.object({
  action: z.enum(["authorize", "deny", "execute"]),
  typedConfirmation: z.string().max(300).optional(),
  reason: z.string().max(1000).optional(),
  /** Optional summary returned by the executing integration (for the audit). */
  effectSummary: z.string().max(1000).optional(),
});

export const POST = withApi(
  "operator",
  async ({ actor, body, params }) => {
    const input = body as z.infer<typeof transitionSchema>;
    switch (input.action) {
      case "authorize": {
        if (input.typedConfirmation === undefined) {
          throw new Error("typedConfirmation is required to authorize a reserved action.");
        }
        const request = await authorizeReservedActionRequest(actor, params.id, input.typedConfirmation);
        return jsonOk({ request });
      }
      case "deny": {
        const request = await denyReservedActionRequest(actor, params.id, input.reason ?? "Denied by operator.");
        return jsonOk({ request });
      }
      case "execute": {
        const request = await executeReservedAction(actor, params.id, async () =>
          input.effectSummary ?? "Executed (integration point).",
        );
        return jsonOk({ request });
      }
      default:
        throw new Error("Unsupported action.");
    }
  },
  { parse: transitionSchema },
);
