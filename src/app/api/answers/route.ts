import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import { answerQuestion, listAnswers } from "@/services/memory";

export const dynamic = "force-dynamic";

const askSchema = z.object({ question: z.string().min(1).max(1000) });

export const GET = withApi("auditor", async ({ actor }) => {
  return jsonOk({ answers: await listAnswers(actor.tenantId) });
});

/**
 * Ask the approved knowledge base. Supported answers cite approved chunks;
 * unsupported questions are REFUSED (BR-MEM-004) — never improvised.
 */
export const POST = withApi(
  "auditor",
  async ({ actor, body }) => {
    const input = body as z.infer<typeof askSchema>;
    const { decision, answerId } = await answerQuestion(actor, input.question);
    void answerId;
    return jsonOk(decision, { status: decision.status === "supported" ? 200 : 422 });
  },
  { parse: askSchema },
);
