/**
 * Reserved-action policy (BR-RES-001..004).
 *
 * `send`, `delete` and `pay` are human-reserved actions: no agent and no
 * automation may execute them. An agent MAY *request* a reserved action; a
 * human MUST then authorize it by typing the exact confirmation phrase for
 * the specific resource, and only then can the human operator execute it.
 * Every state transition is audited.
 */

export type ReservedAction = "send" | "delete" | "pay";

/**
 * Deterministic per-resource confirmation phrase. The resource identity is
 * embedded in the phrase so a stale or misdirected confirmation cannot match.
 */
export function requiredConfirmationPhrase(
  action: ReservedAction,
  resourceType: string,
  resourceId: string,
): string {
  const verb =
    action === "send" ? "SEND" : action === "delete" ? "DELETE" : "PAY";
  return `${verb} ${resourceType.toUpperCase()} ${resourceId}`;
}

export interface AuthorizationDecision {
  allowed: boolean;
  reason: string;
}

/** Rule: agents/system actors can request, humans only authorize (BR-RES-002). */
export function canRequestReservedAction(
  actorType: "human" | "agent" | "system",
): AuthorizationDecision {
  return {
    allowed: true,
    reason:
      "Any actor may request a reserved action; authorization is human-only.",
  };
}

/** Rule: authorization requires a human AND an exact typed phrase (BR-RES-003). */
export function authorizeReservedAction(
  actorType: "human" | "agent" | "system",
  typedConfirmation: string | null | undefined,
  requiredPhrase: string,
): AuthorizationDecision {
  if (actorType !== "human") {
    return {
      allowed: false,
      reason:
        "Reserved actions can only be authorized by a human. Agents may not authorize.",
    };
  }
  const typed = (typedConfirmation ?? "").trim();
  if (typed.length === 0) {
    return { allowed: false, reason: "Typed confirmation is required." };
  }
  if (typed !== requiredPhrase) {
    return {
      allowed: false,
      reason: `Typed confirmation does not match. Expected: "${requiredPhrase}".`,
    };
  }
  return { allowed: true, reason: "Authorized." };
}

/** Rule: execution requires prior authorization and must not be expired (BR-RES-004). */
export function canExecuteReservedAction(
  status: "pending" | "authorized" | "executed" | "denied" | "expired" | "cancelled",
  expiresAt: Date,
  now: Date,
): AuthorizationDecision {
  if (status === "executed") {
    return { allowed: false, reason: "Already executed." };
  }
  if (status !== "authorized") {
    return {
      allowed: false,
      reason: `Action is ${status}; only authorized actions can be executed.`,
    };
  }
  if (expiresAt.getTime() < now.getTime()) {
    return {
      allowed: false,
      reason: "Authorization expired — request a new reserved-action request.",
    };
  }
  return { allowed: true, reason: "Execution permitted." };
}

export const RESERVED_ACTIONS: ReservedAction[] = ["send", "delete", "pay"];

/** What each reserved action may target in v1 (documented boundary). */
export const RESERVED_ACTION_SCOPES: Record<ReservedAction, string> = {
  send: "Dispatch an approved outbound message on behalf of the company.",
  delete: "Permanently remove a governed record (sentence, document, ticket).",
  pay: "Commit a monetary transfer above the automated threshold.",
};

/** Request TTL: unclaimed reserved-action requests expire after 24 hours. */
export const RESERVED_ACTION_TTL_MS = 24 * 60 * 60 * 1000;
