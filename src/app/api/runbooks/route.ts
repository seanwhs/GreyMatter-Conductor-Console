import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import { createRunbook, listRunbooks } from "@/services/handover";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  title: z.string().min(1).max(300),
  description: z.string().max(2000).default(""),
  contentMd: z.string().min(1).max(100_000),
});

export const GET = withApi("auditor", async ({ actor }) => {
  return jsonOk({ runbooks: await listRunbooks(actor.tenantId) });
});

export const POST = withApi(
  "operator",
  async ({ actor, body }) => {
    const input = body as z.infer<typeof createSchema>;
    const runbook = await createRunbook(actor, input);
    return jsonOk({ runbook }, { status: 201 });
  },
  { parse: createSchema, idempotent: "POST /api/runbooks" },
);
