import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import { listReservedActions, requestReservedAction } from "@/services/reserved";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  action: z.enum(["send", "delete", "pay"]),
  resourceType: z.string().min(1).max(100),
  resourceId: z.string().min(1).max(200),
  payload: z.record(z.string(), z.unknown()).default({}),
  /** Declared actor kind — agents self-identify when requesting via API. */
  actorType: z.enum(["human", "agent", "system"]).default("human"),
});

export const GET = withApi("auditor", async ({ actor }) => {
  return jsonOk({ requests: await listReservedActions(actor.tenantId) });
});

/**
 * Request a reserved action. Agents may request; only humans authorize.
 * The response includes the exact typed-confirmation phrase the human must
 * enter during authorization.
 */
export const POST = withApi(
  "operator",
  async ({ actor, body }) => {
    const input = body as z.infer<typeof requestSchema>;
    const request = await requestReservedAction(actor, input, input.actorType);
    return jsonOk(
      {
        request,
        requiredConfirmation: request.requiredConfirmation,
        note: "Authorization requires a human to type this exact confirmation phrase.",
      },
      { status: 201 },
    );
  },
  { parse: requestSchema, idempotent: "POST /api/reserved-actions" },
);
