import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import { runGate } from "@/services/gates";

export const dynamic = "force-dynamic";

const runSchema = z.object({
  trigger: z.enum(["manual", "scheduled", "pre_release"]).default("manual"),
  externalEvidence: z
    .object({
      tests: z
        .object({
          total: z.number().int().min(0),
          passed: z.number().int().min(0),
          failed: z.number().int().min(0),
          skipped: z.number().int().min(0).optional(),
        })
        .optional(),
      build: z.object({ succeeded: z.boolean(), durationMs: z.number().int().optional() }).optional(),
    })
    .partial()
    .optional(),
});

/** Create + evaluate a gate run with live system evidence (+ optional CI evidence). */
export const POST = withApi(
  "operator",
  async ({ actor, body, params }) => {
    const input = body as z.infer<typeof runSchema>;
    const result = await runGate(actor, params.id, {
      trigger: input.trigger,
      externalEvidence: input.externalEvidence,
    });
    return jsonOk(
      {
        run: result.run,
        verdict: result.evaluation.verdict,
        checks: result.evaluation.checks,
        summary: result.evaluation.summary,
      },
      { status: 201 },
    );
  },
  { parse: runSchema },
);
