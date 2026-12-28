import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import { listDocuments, registerDocument } from "@/services/memory";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  title: z.string().min(1).max(300),
  sourceType: z.enum(["manual", "file", "url", "provider"]).default("manual"),
  sourceUri: z.string().max(2000).default(""),
});

export const GET = withApi("auditor", async ({ actor }) => {
  return jsonOk({ documents: await listDocuments(actor.tenantId) });
});

export const POST = withApi(
  "operator",
  async ({ actor, body }) => {
    const input = body as z.infer<typeof createSchema>;
    const document = await registerDocument(actor, input);
    return jsonOk({ document }, { status: 201 });
  },
  { parse: createSchema, idempotent: "POST /api/documents" },
);
