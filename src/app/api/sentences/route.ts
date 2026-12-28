import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import { createSentence, listSentences, type ScopeSpec } from "@/services/sentences";

export const dynamic = "force-dynamic";

const scopeSchema = z.object({
  domains: z.array(z.string().min(1)).min(1, "Scope must list at least one domain."),
  environment: z.enum(["production", "staging", "development", "internal"]),
});

const createSchema = z.object({
  title: z.string().min(1).max(200),
  statement: z.string().min(1).max(4000),
  scope: scopeSchema,
  permittedTools: z.array(z.string().min(1)).default([]),
  expiresAt: z.string().datetime().optional().nullable(),
});

export const GET = withApi("auditor", async ({ actor }) => {
  const rows = await listSentences(actor.tenantId);
  return jsonOk({ sentences: rows });
});

export const POST = withApi(
  "operator",
  async ({ actor, body }) => {
    const input = body as z.infer<typeof createSchema>;
    const sentence = await createSentence(actor, {
      title: input.title,
      statement: input.statement,
      scope: input.scope as ScopeSpec,
      permittedTools: input.permittedTools,
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
    });
    return jsonOk({ sentence }, { status: 201 });
  },
  { parse: createSchema, idempotent: "POST /api/sentences" },
);
