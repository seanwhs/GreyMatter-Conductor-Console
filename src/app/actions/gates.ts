"use server";

import { runAction, fd as str } from "./action-utils";
import { createGate, runGate, overrideRun } from "@/services/gates";

export async function createGateAction(fd: FormData): Promise<void> {
  await runAction("/gates", async (actor) => {
    const CHECK_TYPES = ["tests_pass", "build_succeeds", "audit_chain_intact", "budget_within_ceiling", "review_capacity_available", "knowledge_current"] as const;
    const checks: { type: (typeof CHECK_TYPES)[number] }[] = CHECK_TYPES.filter((t) => fd.get(`check_${t}`) === "on").map((t) => ({ type: t }));
    const gate = await createGate(actor, {
      name: str(fd, "name"),
      description: str(fd, "description"),
      checks,
    });
    return `Gate ${gate.reference} created with ${checks.length} checks.`;
  });
}

export async function runGateAction(fd: FormData): Promise<void> {
  await runAction("/gates", async (actor) => {
    const gateId = str(fd, "gateId");
    const testsPassed = fd.get("testsPassed") === "on";
    const testsTotal = Number(str(fd, "testsTotal") || "0");
    const testsFailed = testsPassed ? 0 : Number(str(fd, "testsFailed") || "1");
    const buildOk = fd.get("buildOk") === "on";
    const { run, evaluation } = await runGate(actor, gateId, {
      trigger: "manual",
      externalEvidence: {
        tests: {
          total: testsTotal,
          passed: testsPassed ? testsTotal : Math.max(0, testsTotal - testsFailed),
          failed: testsFailed,
        },
        build: { succeeded: buildOk },
      },
    });
    return `Run ${run.reference}: ${evaluation.verdict.toUpperCase()} — ${evaluation.summary}`;
  });
}

export async function overrideRunAction(fd: FormData): Promise<void> {
  await runAction("/gates", async (actor) => {
    const run = await overrideRun(actor, str(fd, "runId"), str(fd, "rationale"));
    return `Run ${run.reference} overridden with rationale.`;
  });
}
