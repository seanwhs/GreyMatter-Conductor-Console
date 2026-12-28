"use server";

import { runAction, fd as str } from "./action-utils";
import {
  createSentence,
  decideApproval,
  renewSentence,
  reviseSentence,
  revokeSentence,
  submitForApproval,
} from "@/services/sentences";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

export async function createSentenceAction(fd: FormData): Promise<void> {
  await runAction("/sentences", async (actor) => {
    const domains = str(fd, "domains").split(",").map((d) => d.trim()).filter(Boolean);
    const sentence = await createSentence(actor, {
      title: str(fd, "title"),
      statement: str(fd, "statement"),
      scope: { domains, environment: str(fd, "environment") || "production" },
      permittedTools: str(fd, "permittedTools").split(",").map((t) => t.trim()).filter(Boolean),
      expiresAt: str(fd, "expiresAt") ? new Date(str(fd, "expiresAt")) : null,
    });
    return `Sentence ${sentence.reference} created in draft.`;
  });
}

export async function sentenceTransitionAction(fd: FormData): Promise<void> {
  const id = str(fd, "id");
  await runAction("/sentences", async (actor) => {
    const action = str(fd, "action");
    let message = "";
    switch (action) {
      case "submit": {
        const s = await submitForApproval(actor, id);
        message = `${s.reference} submitted for approval.`;
        break;
      }
      case "approve": {
        const r = await decideApproval(actor, id, "approved", str(fd, "rationale"));
        message =
          r.chargedUnits >= 0
            ? `${r.sentence.reference} approved (${r.chargedUnits} review units charged).`
            : `${r.sentence.reference} approved — capacity ledger at ceiling, see the Capacity page.`;
        break;
      }
      case "reject": {
        const r = await decideApproval(actor, id, "rejected", str(fd, "rationale") || "Rejected.");
        message = `${r.sentence.reference} rejected.`;
        break;
      }
      case "revoke": {
        const s = await revokeSentence(actor, id, str(fd, "reason") || "Revoked by operator.");
        message = `${s.reference} revoked.`;
        break;
      }
      case "renew": {
        const s = await renewSentence(actor, id, new Date(str(fd, "expiresAt")));
        message = `${s.reference} renewed until ${str(fd, "expiresAt")}.`;
        break;
      }
      case "revise": {
        const s = await reviseSentence(
          actor,
          id,
          {
            title: str(fd, "title") || "Untitled sentence",
            statement: str(fd, "statement"),
            scope: {
              domains: str(fd, "domains").split(",").map((d) => d.trim()).filter(Boolean),
              environment: str(fd, "environment") || "production",
            },
            permittedTools: str(fd, "permittedTools").split(",").map((t) => t.trim()).filter(Boolean),
          },
          str(fd, "changeNote") || "Revised via console.",
        );
        message = `${s.reference} revised to v${s.currentVersion} — re-approval required.`;
        break;
      }
      default:
        throw new Error("Unknown action.");
    }
    return message;
  });
  revalidatePath(`/sentences/${id}`);
  redirect(`/sentences/${id}`);
}
