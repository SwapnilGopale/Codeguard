import { describe, expect, it } from "vitest";
import {
  highComplexityRule,
  largeFunctionRule,
  tooManyParametersRule,
} from "../../src/rules/complexity/function-rules.js";
import { makeContext } from "../test-utils.js";

describe("CG101 function complexity", () => {
  it("flags a function above the complexity threshold", () => {
    const source = `
      function f(x: number) {
        if (x > 1) { return 1; }
        if (x > 2) { return 2; }
        if (x > 3) { return 3; }
        if (x > 4) { return 4; }
        if (x > 5) { return 5; }
        if (x > 6) { return 6; }
        if (x > 7) { return 7; }
        if (x > 8) { return 8; }
        if (x > 9) { return 9; }
        if (x > 10) { return 10; }
        return 0;
      }
    `;
    const violations = highComplexityRule.analyze(makeContext(source));
    expect(violations).toHaveLength(1);
    expect(violations[0]?.ruleId).toBe("CG101");
  });

  it("does not flag a simple function", () => {
    const source = `function f(x: number) { return x + 1; }`;
    expect(highComplexityRule.analyze(makeContext(source))).toHaveLength(0);
  });

  it("respects a custom threshold from config", () => {
    const source = `
      function f(x: number) {
        if (x > 1) { return 1; }
        return 0;
      }
    `;
    const violations = highComplexityRule.analyze(
      makeContext(source, { thresholds: { maxComplexity: 1 } }),
    );
    expect(violations).toHaveLength(1);
  });
});

describe("CG102 large function", () => {
  it("flags a function exceeding the max line count", () => {
    const body = Array.from({ length: 60 }, (_, i) => `  const x${i} = ${i};`).join("\n");
    const source = `function f() {\n${body}\n}`;
    const violations = largeFunctionRule.analyze(makeContext(source));
    expect(violations).toHaveLength(1);
  });

  it("does not flag a short function", () => {
    const source = `function f() { return 1; }`;
    expect(largeFunctionRule.analyze(makeContext(source))).toHaveLength(0);
  });

  it("boundary: a function exactly at the threshold is not flagged", () => {
    // 50 lines total between the braces (inclusive) should sit right at the default threshold.
    const body = Array.from({ length: 48 }, (_, i) => `  const x${i} = ${i};`).join("\n");
    const source = `function f() {\n${body}\n}`;
    const violations = largeFunctionRule.analyze(makeContext(source));
    expect(violations).toHaveLength(0);
  });
});

describe("CG104 too many parameters", () => {
  it("flags a function with more than the max parameters", () => {
    const source = `function f(a,b,c,d,e,f) { return a; }`;
    const violations = tooManyParametersRule.analyze(makeContext(source));
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain("6 parameters");
  });

  it("does not flag a function within the limit", () => {
    const source = `function f(a,b,c) { return a; }`;
    expect(tooManyParametersRule.analyze(makeContext(source))).toHaveLength(0);
  });

  it("suppression: an inline codeguard-disable comment silences the rule", () => {
    const source = [
      "// codeguard-disable-next-line CG104",
      "function f(a,b,c,d,e,f) { return a; }",
    ].join("\n");
    // The rule itself doesn't know about suppression (that's applied by the
    // pipeline), so this test documents the contract: raw analyze() still
    // reports it, and the pipeline is responsible for filtering it out.
    const violations = tooManyParametersRule.analyze(makeContext(source));
    expect(violations).toHaveLength(1);
  });
});
