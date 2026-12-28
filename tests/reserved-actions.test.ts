import { describe, expect, it } from "vitest";
import {
  authorizeReservedAction,
  canExecuteReservedAction,
  canRequestReservedAction,
  requiredConfirmationPhrase,
  RESERVED_ACTIONS,
} from "@/core/reserved-actions";

describe("reserved actions (BR-RES-001..004)", () => {
  it("confirmation phrase embeds verb, resource type and id", () => {
    expect(requiredConfirmationPhrase("delete", "sentence", "SEN-0001")).toBe("DELETE SENTENCE SEN-0001");
    expect(requiredConfirmationPhrase("send", "message", "MSG-9")).toBe("SEND MESSAGE MSG-9");
    expect(requiredConfirmationPhrase("pay", "invoice", "INV-42")).toBe("PAY INVOICE INV-42");
  });
  it("phrase is deterministic per resource", () => {
    expect(requiredConfirmationPhrase("pay", "invoice", "INV-42")).toBe(
      requiredConfirmationPhrase("pay", "invoice", "INV-42"),
    );
  });
  it("any actor type may request a reserved action", () => {
    expect(canRequestReservedAction("agent").allowed).toBe(true);
    expect(canRequestReservedAction("human").allowed).toBe(true);
    expect(canRequestReservedAction("system").allowed).toBe(true);
  });
  it("BR-RES-002: agents may never authorize", () => {
    const phrase = requiredConfirmationPhrase("delete", "document", "DOC-0001");
    expect(authorizeReservedAction("agent", phrase, phrase).allowed).toBe(false);
    expect(authorizeReservedAction("system", phrase, phrase).allowed).toBe(false);
  });
  it("BR-RES-003: humans authorize only with the exact typed phrase", () => {
    const phrase = requiredConfirmationPhrase("delete", "document", "DOC-0001");
    expect(authorizeReservedAction("human", phrase, phrase).allowed).toBe(true);
    expect(authorizeReservedAction("human", ` ${phrase} `, phrase).allowed).toBe(true); // trimmed
    expect(authorizeReservedAction("human", "delete document", phrase).allowed).toBe(false);
    expect(authorizeReservedAction("human", "", phrase).allowed).toBe(false);
    expect(authorizeReservedAction("human", null, phrase).allowed).toBe(false);
    const wrongResource = authorizeReservedAction("human", phrase, requiredConfirmationPhrase("delete", "ticket", "TIK-1"));
    expect(wrongResource.allowed).toBe(false);
    expect(wrongResource.reason).toContain("does not match");
  });
  it("BR-RES-004: execution requires authorized status and unexpired window", () => {
    const now = new Date("2026-01-01T12:00:00Z");
    const expiry = new Date("2026-01-01T13:00:00Z");
    expect(canExecuteReservedAction("pending", expiry, now).allowed).toBe(false);
    expect(canExecuteReservedAction("denied", expiry, now).allowed).toBe(false);
    expect(canExecuteReservedAction("executed", expiry, now).allowed).toBe(false);
    expect(canExecuteReservedAction("authorized", expiry, now).allowed).toBe(true);
    expect(canExecuteReservedAction("authorized", new Date("2026-01-01T11:00:00Z"), now).allowed).toBe(false);
  });
  it("only three actions are reserved", () => {
    expect(RESERVED_ACTIONS).toEqual(["send", "delete", "pay"]);
  });
});
