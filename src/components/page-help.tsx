"use client";

import { usePathname } from "next/navigation";

type Help = { title: string; what: string; steps: string[] };

const HELP: Record<string, Help> = {
  "": {
    title: "What is Greymatter?",
    what: "A control room for a business that uses AI agents. You write the rules, approve what matters and keep a record of what happened. It does not run an AI agent for you.",
    steps: [
      "Sentences: write a rule for your agents, submit it and approve it.",
      "Memory: add the documents that answers may be based on, and approve them.",
      "Gates: create a checklist that a release must pass, then run it.",
      "Audit: see who did what, and export the record.",
    ],
  },
  sentences: {
    title: "Sentences are the standing rules for your agents",
    what: "Each one says what an agent must do, in which areas and with which tools.",
    steps: [
      "Fill in New sentence and click Create draft. List at least one domain, such as support.",
      "Open the draft and submit it for approval.",
      "Approve or reject it. Editing an approved rule means approving it again.",
    ],
  },
  gates: {
    title: "Gates decide whether something is ready to release",
    what: "A gate is a set of checks. The result is pass, warn or fail, and only a warn can be overridden, with a reason.",
    steps: ["Define a gate and pick its checks.", "Run an evaluation with your latest figures.", "Read the verdict and fix anything that failed."],
  },
  queue: {
    title: "The queue tracks work promised to customers",
    what: "Failed tickets are retried, then set aside for you to recover. This version does not send or perform the work itself.",
    steps: [
      "Create a ticket describing what was promised.",
      "Click Run worker tick to process due tickets. Nothing runs them automatically yet.",
      "Use a shutter to pause one type of ticket.",
    ],
  },
  memory: {
    title: "Memory answers questions from approved documents only",
    what: "Every answer cites its source. If no approved document covers the question, it refuses.",
    steps: ["Register a document.", "Add its content as a version.", "Approve it, then ask your question."],
  },
  capacity: {
    title: "Capacity shows your review time and AI spend for the day",
    what: "Approvals and other reviews use up review units, so you do not approve more than you can properly check.",
    steps: ["Check today's totals.", "Record AI costs as you incur them.", "Change the daily limits under Settings."],
  },
  handover: {
    title: "Handover prepares someone else to run the business",
    what: "Readiness is worked out from what has been written down and rehearsed.",
    steps: ["Write a runbook, using - [ ] for checklist lines.", "Publish it and record a rehearsal.", "Start a handover and complete the missing items."],
  },
  reserved: {
    title: "Reserved actions need a human: send, delete and pay",
    what: "This page records permission and the outcome. It does not send, delete or pay anything itself.",
    steps: ["Create a request.", "Authorize it by typing the phrase shown.", "Carry out the action, then record it with Execute."],
  },
  audit: {
    title: "Audit is the record of every change",
    what: "Entries are chained together, so tampering can be detected.",
    steps: ["Search for an event.", "Check chain integrity.", "Export a copy to keep somewhere else."],
  },
  settings: {
    title: "Settings control your daily limits",
    what: "Set the review budget, warning level, spend ceiling and the units each activity costs.",
    steps: ["Change the values.", "Click Save settings."],
  },
};

export function PageHelp() {
  const section = usePathname().split("/")[1] ?? "";
  const help = HELP[section];
  if (!help) return null;
  return (
    <details key={section} open className="mb-5 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-4 py-3 text-sm">
      <summary className="cursor-pointer font-semibold">{help.title}</summary>
      <p className="mt-2 max-w-prose">{help.what}</p>
      <ol className="mt-2 max-w-prose list-decimal space-y-1 pl-5 text-[var(--color-muted-foreground)]">
        {help.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </details>
  );
}
