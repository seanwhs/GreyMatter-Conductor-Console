/**
 * Governed-memory engine (BR-MEM-001..004) — "Cage the Memory".
 *
 * The approved knowledge repository answers questions ONLY from approved
 * document chunks and every supported answer carries citation identifiers of
 * the form  DOC-0001#v2#c3  (document reference + version + chunk index).
 * If no approved chunk provides sufficient evidence the engine refuses to
 * answer rather than improvise — that refusal is the product's core
 * epistemic guarantee.
 *
 * Matching is deliberately lexical and transparent (token overlap with
 * coverage/specificity weighting), NOT an embedding similarity: every
 * accept/reject must be explainable by looking at the words involved.
 */
import { canonicalHash } from "./canonical";

export interface ChunkInput {
  content: string;
  index: number;
}

export interface BuiltChunk extends ChunkInput {
  citationId: string;
  contentHash: string;
  tokenCount: number;
}

const TARGET_CHUNK_CHARS = 800;
const PARAGRAPH_BREAK = /\n\s*\n/;

/** Split content into paragraphs, then pack paragraphs into ~800-char chunks. */
export function chunkContent(content: string): string[] {
  const normalized = content.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];
  const paragraphs = normalized.split(PARAGRAPH_BREAK).map((p) => p.trim());
  const chunks: string[] = [];
  let current = "";

  for (const paragraph of paragraphs) {
    if (!paragraph) continue;
    if (current.length === 0) {
      current = paragraph;
    } else if (current.length + 1 + paragraph.length <= TARGET_CHUNK_CHARS) {
      current = `${current}\n\n${paragraph}`;
    } else {
      chunks.push(current);
      current = paragraph;
    }
    // A single oversized paragraph becomes its own chunk (no mid-sentence cuts).
    if (current.length >= TARGET_CHUNK_CHARS) {
      chunks.push(current);
      current = "";
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/** Build citation-id-stamped chunks for a document version. */
export async function buildChunks(
  documentReference: string,
  version: number,
  content: string,
): Promise<BuiltChunk[]> {
  const texts = chunkContent(content);
  const chunks: BuiltChunk[] = [];
  for (let i = 0; i < texts.length; i++) {
    chunks.push({
      content: texts[i],
      index: i,
      citationId: `${documentReference}#v${version}#c${i + 1}`,
      contentHash: await canonicalHash({
        reference: documentReference,
        version,
        index: i,
        content: texts[i],
      }),
      tokenCount: tokenize(texts[i]).length,
    });
  }
  return chunks;
}

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "but", "of", "to", "in", "on", "for", "with",
  "is", "are", "was", "were", "be", "been", "it", "this", "that", "as", "at",
  "by", "from", "we", "you", "i", "our", "your", "their", "its", "not", "no",
  // question/auxiliary words — questions must score on their content words
  "what", "when", "where", "which", "who", "whom", "why", "how", "do", "does",
  "did", "can", "could", "should", "would", "will", "shall", "may", "might",
  "must", "am", "being", "have", "has", "had", "there", "here", "they", "them",
  "us", "me", "my", "any", "all", "about", "into", "if", "then", "also",
]);

/** Lowercase word tokens without stopwords. */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

export interface ScoredChunk {
  citationId: string;
  content: string;
  score: number;
  matchedTokens: string[];
}

export interface EvidenceMatch {
  supported: boolean;
  citations: ScoredChunk[];
  maxScore: number;
  threshold: number;
}

/** Minimum normalized overlap score for a chunk to count as evidence. */
export const SUPPORT_THRESHOLD = 0.34;
/** Question coverage required of the best chunk. */
export const COVERAGE_THRESHOLD = 0.5;

/**
 * Score candidate chunks against a question. Score blends:
 *  - fraction of question tokens present in the chunk (coverage)
 *  - fraction of chunk tokens hit by the question (specificity)
 */
export function scoreChunks(
  question: string,
  chunks: { citationId: string; content: string }[],
): ScoredChunk[] {
  const qTokens = Array.from(new Set(tokenize(question)));
  if (qTokens.length === 0) return [];
  const qSet = new Set(qTokens);

  return chunks
    .map((chunk) => {
      const cTokens = tokenize(chunk.content);
      const cSet = new Set(cTokens);
      let hits = 0;
      for (const token of qTokens) if (cSet.has(token)) hits += 1;
      const coverage = hits / qTokens.length;
      let specificityHits = 0;
      for (const token of cTokens) if (qSet.has(token)) specificityHits += 1;
      const specificity = cTokens.length === 0 ? 0 : specificityHits / cTokens.length;
      const score = Math.round((0.7 * coverage + 0.3 * specificity) * 1000) / 1000;
      const matchedTokens = qTokens.filter((t) => cSet.has(t));
      return { citationId: chunk.citationId, content: chunk.content, score, matchedTokens };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
}

/**
 * Decide whether an answer is supportable (BR-MEM-003).
 * Supported ⇔ best chunk ≥ SUPPORT_THRESHOLD AND covers ≥ COVERAGE_THRESHOLD
 * of the question's tokens.
 */
export function decideSupport(
  question: string,
  chunks: { citationId: string; content: string }[],
): EvidenceMatch {
  const scored = scoreChunks(question, chunks);
  const best = scored[0];
  if (!best) {
    return { supported: false, citations: [], maxScore: 0, threshold: SUPPORT_THRESHOLD };
  }
  const qTokens = Array.from(new Set(tokenize(question)));
  const coverage = qTokens.length === 0 ? 0 : best.matchedTokens.length / qTokens.length;
  const supported =
    best.score >= SUPPORT_THRESHOLD && coverage >= COVERAGE_THRESHOLD;
  const citations = supported
    ? scored.filter((s) => s.score >= SUPPORT_THRESHOLD).slice(0, 5)
    : [];
  return {
    supported,
    citations,
    maxScore: best.score,
    threshold: SUPPORT_THRESHOLD,
  };
}

export interface AnswerDecision {
  status: "supported" | "refused_unsupported";
  answerText: string;
  citations: string[];
}

/** Compose the final answer (supported) or refusal (BR-MEM-004). */
export function composeAnswer(question: string, match: EvidenceMatch): AnswerDecision {
  if (!match.supported || match.citations.length === 0) {
    return {
      status: "refused_unsupported",
      answerText:
        "I cannot answer this from approved knowledge. No approved document provides sufficient evidence for this question, and I will not improvise. Add or approve a document covering it, then ask again.",
      citations: [],
    };
  }
  const body = match.citations.map((c) => `${c.content.trim()}`).join("\n\n");
  const cites = match.citations.map((c) => c.citationId);
  return {
    status: "supported",
    answerText: `${body}\n\nSources: ${cites.join(", ")}`,
    citations: cites,
  };
}
