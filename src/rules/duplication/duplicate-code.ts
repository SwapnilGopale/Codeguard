import ts from "typescript";
import crypto from "node:crypto";
import type { Violation } from "../../types/index.js";
import type { AnalysisContext, Rule } from "../types.js";
import { positionOf } from "../ast-utils.js";

interface Chunk {
  file: string;
  startLine: number;
  endLine: number;
  normalizedSignature: string;
  statementCount: number;
}

interface DuplicateCluster {
  locations: Chunk[];
}

const SHARED_KEY = "CG201:clusters";

/** Reduces a statement to a structural shape: node kinds only, identifiers/literals normalized. */
function normalizeStatement(node: ts.Node): string {
  const parts: string[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n)) {
      parts.push("ID");
      return;
    }
    if (
      ts.isStringLiteral(n) ||
      ts.isNumericLiteral(n) ||
      ts.isNoSubstitutionTemplateLiteral(n)
    ) {
      parts.push("LIT");
      return;
    }
    parts.push(String(n.kind));
    n.forEachChild(visit);
  };
  visit(node);
  return parts.join(",");
}

function collectStatementBlocks(sourceFile: ts.SourceFile): ts.Statement[][] {
  const blocks: ts.Statement[][] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isBlock(node) || ts.isSourceFile(node)) {
      const statements = ts.isBlock(node) ? node.statements : node.statements;
      if (statements.length > 0) blocks.push([...statements]);
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return blocks;
}

function buildClusters(
  allSources: AnalysisContext["allSources"],
  minStatements: number,
): DuplicateCluster[] {
  const chunksBySignature = new Map<string, Chunk[]>();

  for (const [filePath, entry] of allSources) {
    if (!entry.sourceFile) continue;
    const blocks = collectStatementBlocks(entry.sourceFile);
    for (const statements of blocks) {
      for (let start = 0; start + minStatements <= statements.length; start++) {
        const window = statements.slice(start, start + minStatements);
        // Skip trivial windows (e.g. all single-token statements like a run of imports).
        const totalNodeText = window.map((s) => s.getText(entry.sourceFile)).join("");
        if (totalNodeText.replace(/\s/g, "").length < 60) continue;

        const signatureParts = window.map(normalizeStatement);
        const signature = crypto
          .createHash("sha1")
          .update(signatureParts.join("|"))
          .digest("hex");

        const firstStmt = window[0]!;
        const lastStmt = window[window.length - 1]!;
        const chunk: Chunk = {
          file: filePath,
          startLine: positionOf(entry.sourceFile, firstStmt.getStart(entry.sourceFile)).line,
          endLine: positionOf(entry.sourceFile, lastStmt.getEnd()).line,
          normalizedSignature: signature,
          statementCount: minStatements,
        };
        const existing = chunksBySignature.get(signature);
        if (existing) existing.push(chunk);
        else chunksBySignature.set(signature, [chunk]);
      }
    }
  }

  const clusters: DuplicateCluster[] = [];
  for (const chunks of chunksBySignature.values()) {
    // Require at least two occurrences in *different* files/locations (not overlapping windows of the same block).
    const distinctLocations: Chunk[] = [];
    for (const chunk of chunks) {
      const overlapsExisting = distinctLocations.some(
        (c) =>
          c.file === chunk.file &&
          chunk.startLine <= c.endLine &&
          chunk.endLine >= c.startLine,
      );
      if (!overlapsExisting) distinctLocations.push(chunk);
    }
    if (distinctLocations.length >= 2) {
      clusters.push({ locations: distinctLocations });
    }
  }
  return clusters;
}

export const duplicateCodeRule: Rule = {
  id: "CG201",
  name: "Duplicate code",
  description:
    "Detects structurally similar code blocks (normalized for identifier/literal names) repeated across the changed files.",
  category: "duplication",
  severity: "warning",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    let clusters = context.shared.get(SHARED_KEY) as DuplicateCluster[] | undefined;
    if (!clusters) {
      const minStatements = Math.max(3, Math.round(context.config.thresholds.minDuplicateLines / 2));
      clusters = buildClusters(context.allSources, minStatements);
      context.shared.set(SHARED_KEY, clusters);
    }

    const violations: Violation[] = [];
    const rawFindings: Array<{
      startLine: number;
      endLine: number;
      totalOccurrences: number;
      otherLocations: string[];
    }> = [];

    for (const cluster of clusters) {
      const inThisFile = cluster.locations.filter((l) => l.file === context.file.path);
      if (inThisFile.length === 0) continue;

      for (const location of inThisFile) {
        const otherLocations = cluster.locations
          .filter((l) => l !== location)
          .slice(0, 3)
          .map((l) => `${relative(l.file)}:${l.startLine}`);
        rawFindings.push({
          startLine: location.startLine,
          endLine: location.endLine,
          totalOccurrences: cluster.locations.length,
          otherLocations,
        });
      }
    }

    // Merge overlapping/adjacent windows (from the sliding-window scan) into
    // single contiguous reports so the developer sees one finding per
    // duplicated block instead of one per statement offset.
    rawFindings.sort((a, b) => a.startLine - b.startLine);
    for (const finding of rawFindings) {
      const last = violations[violations.length - 1];
      if (last && finding.startLine <= (last.endLine ?? last.startLine) + 1) {
        last.endLine = Math.max(last.endLine ?? last.startLine, finding.endLine);
        continue;
      }
      const locationList = finding.otherLocations.join(", ");
      violations.push({
        ruleId: "CG201",
        severity: "warning",
        message: `Possible duplicate implementation (${finding.totalOccurrences} occurrences). Also found at ${locationList}.`,
        explanation:
          "Repeated structural logic increases the cost of future changes since every copy must be updated in sync. Consider extracting a shared function.",
        file: context.file.path,
        startLine: finding.startLine,
        endLine: finding.endLine,
        suggestion: "Extract the shared logic into a single reusable function.",
      });
    }
    return violations;
  },
};

function relative(filePath: string): string {
  return filePath.split("/").slice(-2).join("/");
}
