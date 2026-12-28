import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import {
  addDocumentVersion,
  archiveDocument,
  decideDocument,
  getDocument,
} from "@/services/memory";

export const dynamic = "force-dynamic";

const transitionSchema = z.object({
  action: z.enum(["add_version", "approve", "reject", "archive"]),
  content: z.string().max(200_000).optional(),
  rationale: z.string().max(2000).optional(),
});

export const GET = withApi("auditor", async ({ actor, params }) => {
  const found = await getDocument(actor.tenantId, params.id);
  if (!found) return jsonOk({ error: { code: "not_found", message: "Document not found in this tenant." } }, { status: 404 });
  return jsonOk(found);
});

export const POST = withApi(
  "operator",
  async ({ actor, body, params }) => {
    const input = body as z.infer<typeof transitionSchema>;
    switch (input.action) {
      case "add_version": {
        if (!input.content) throw new Error("content is required for add_version.");
        const result = await addDocumentVersion(actor, params.id, input.content);
        return jsonOk({ version: result.version, chunkCount: result.chunkCount });
      }
      case "approve": {
        const document = await decideDocument(actor, params.id, "approved", input.rationale ?? "");
        return jsonOk({ document });
      }
      case "reject": {
        const document = await decideDocument(
          actor,
          params.id,
          "rejected",
          input.rationale ?? "Rejected without rationale.",
        );
        return jsonOk({ document });
      }
      case "archive": {
        const document = await archiveDocument(actor, params.id);
        return jsonOk({ document });
      }
      default:
        throw new Error("Unsupported action.");
    }
  },
  { parse: transitionSchema },
);
