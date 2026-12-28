import { z } from "zod";
import { withApi, jsonOk } from "@/lib/api";
import { recoverDeadLetter } from "@/services/queue";

export const dynamic = "force-dynamic";

const recoverSchema = z.object({ note: z.string().max(1000).default("") });

/** Requeue a dead-lettered ticket with a fresh attempt budget (BR-QUE-005). */
export const POST = withApi(
  "operator",
  async ({ actor, body, params }) => {
    const input = body as z.infer<typeof recoverSchema>;
    const deadLetter = await recoverDeadLetter(actor, params.id, input.note);
    return jsonOk({ deadLetter });
  },
  { parse: recoverSchema },
);
