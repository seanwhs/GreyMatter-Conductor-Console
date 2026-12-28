"use server";

import { runAction, fd as str } from "./action-utils";
import {
  addDocumentVersion,
  answerQuestion,
  archiveDocument,
  decideDocument,
  registerDocument,
} from "@/services/memory";

export async function registerDocumentAction(fd: FormData): Promise<void> {
  await runAction("/memory", async (actor) => {
    const doc = await registerDocument(actor, { title: str(fd, "title") });
    return `Document ${doc.reference} registered — add content next.`;
  });
}

export async function addDocumentVersionAction(fd: FormData): Promise<void> {
  await runAction("/memory", async (actor) => {
    const documentId = str(fd, "documentId");
    const result = await addDocumentVersion(actor, documentId, String(fd.get("content") ?? ""));
    return `v${result.version.version} added with ${result.chunkCount} chunks.`;
  });
}

export async function decideDocumentAction(fd: FormData): Promise<void> {
  await runAction("/memory", async (actor) => {
    const documentId = str(fd, "documentId");
    const decision = str(fd, "decision") as "approved" | "rejected";
    await decideDocument(actor, documentId, decision, str(fd, "rationale"));
    return `Document ${decision}.`;
  });
}

export async function archiveDocumentAction(fd: FormData): Promise<void> {
  await runAction("/memory", async (actor) => {
    await archiveDocument(actor, str(fd, "documentId"));
    return `Document archived and removed from citable evidence.`;
  });
}

export async function askQuestionAction(fd: FormData): Promise<void> {
  await runAction("/memory", async (actor) => {
    const { decision } = await answerQuestion(actor, str(fd, "question"));
    return decision.status === "supported"
      ? `Answer produced with citations: ${decision.citations.join(", ")}`
      : "Refused — no approved evidence supports this question.";
  });
}
