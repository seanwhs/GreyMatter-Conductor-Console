import { describe, expect, it } from "vitest";
import {
  buildChunks,
  chunkContent,
  decideSupport,
  composeAnswer,
  scoreChunks,
  tokenize,
  SUPPORT_THRESHOLD,
} from "@/core/memory-engine";

const DOC = "DOC-0001";

describe("governed memory engine (BR-MEM-001..004)", () => {
  it("chunks content by paragraphs around the target size", () => {
    const paragraphs = Array.from({ length: 20 }, (_, i) => `Paragraph ${i} ${"word ".repeat(40)}`);
    const chunks = chunkContent(paragraphs.join("\n\n"));
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(900); // target 800 with packing slack
    }
  });
  it("keeps oversized single paragraphs intact (no mid-sentence cuts)", () => {
    const big = "x".repeat(1200);
    const chunks = chunkContent(big);
    expect(chunks).toEqual([big]);
  });
  it("returns empty for empty content", () => {
    expect(chunkContent("")).toEqual([]);
    expect(chunkContent("   \n\n  ")).toEqual([]);
  });
  it("BR-MEM-002: buildChunks stamps citation ids DOC-XXXX#vN#cM", async () => {
    const long = Array.from({ length: 12 }, (_, i) => `Section ${i}: ${"content word ".repeat(45)}`).join("\n\n");
    const chunks = await buildChunks(DOC, 2, long);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0].citationId).toBe("DOC-0001#v2#c1");
    expect(chunks[1].citationId).toBe("DOC-0001#v2#c2");
    for (const c of chunks) {
      expect(c.contentHash).toMatch(/^[0-9a-f]{64}$/);
    }
  });
  it("tokenizes to lowercase words without stopwords", () => {
    expect(tokenize("The Refund Policy and SLA")).toEqual(["refund", "policy", "sla"]);
  });
  it("scores chunk overlap", () => {
    const scored = scoreChunks("What is the refund policy?", [
      { citationId: "c1", content: "Our refund policy allows 30 days for all purchases." },
      { citationId: "c2", content: "Office hours are nine to five." },
    ]);
    expect(scored[0].citationId).toBe("c1");
    expect(scored[0].score).toBeGreaterThan(0);
    expect(scored.find((s) => s.citationId === "c2")).toBeUndefined();
  });
  it("BR-MEM-003: supports when evidence covers the question", () => {
    const match = decideSupport("What is the refund policy?", [
      {
        citationId: `${DOC}#v1#c1`,
        content: "The refund policy: customers may request a full refund within 30 days of purchase, no questions asked. Refund requests are processed within five business days by the billing domain.",
      },
    ]);
    expect(match.supported).toBe(true);
    expect(match.citations.length).toBeGreaterThan(0);
  });
  it("BR-MEM-004: refuses when no chunk is relevant", () => {
    const match = decideSupport("What is our vacation leave policy?", [
      { citationId: `${DOC}#v1#c1`, content: "The refund policy allows 30 days." },
    ]);
    expect(match.supported).toBe(false);
  });
  it("refuses when there is no approved knowledge at all", () => {
    const match = decideSupport("Anything?", []);
    expect(match.supported).toBe(false);
    expect(match.maxScore).toBe(0);
  });
  it("composeAnswer builds a refusal that never improvises (BR-MEM-004)", () => {
    const refusal = composeAnswer("What?", { supported: false, citations: [], maxScore: 0, threshold: SUPPORT_THRESHOLD });
    expect(refusal.status).toBe("refused_unsupported");
    expect(refusal.citations).toEqual([]);
    expect(refusal.answerText).toContain("cannot answer");
  });
  it("composeAnswer includes citation ids in a supported answer", async () => {
    const content = "The refund policy allows a full refund within 30 days of purchase. Refunds are processed by the billing team within five business days after approval.";
    const chunks = await buildChunks(DOC, 1, content);
    const match = decideSupport("What does the refund policy allow?", chunks);
    expect(match.supported).toBe(true);
    const answer = composeAnswer("What does the refund policy allow?", match);
    expect(answer.status).toBe("supported");
    expect(answer.citations[0]).toMatch(new RegExp(`^${DOC}#v1#c\\d+$`));
    expect(answer.answerText).toContain("Sources:");
  });
});
