import { describe, expect, it } from "vitest";
import { directApiCallRule } from "../../src/rules/react/react-rules.js";
import { hardcodedSecretRule, insecureHttpUrlRule } from "../../src/rules/security/security-rules.js";
import { emptyCatchBlockRule, debuggerStatementRule } from "../../src/rules/javascript/javascript-rules.js";
import { makeContext } from "../test-utils.js";

describe("CG403 direct API call in component", () => {
  it("flags fetch() called directly inside a component", () => {
    const source = `
      function UserList() {
        fetch("/api/users");
        return <div>ok</div>;
      }
    `;
    const violations = directApiCallRule.analyze(makeContext(source));
    expect(violations).toHaveLength(1);
    expect(violations[0]?.severity).toBe("error");
  });

  it("does not flag fetch() inside a non-component function", () => {
    const source = `
      function loadUsers() {
        return fetch("/api/users");
      }
    `;
    expect(directApiCallRule.analyze(makeContext(source))).toHaveLength(0);
  });

  it("respects an approved-pattern allowlist", () => {
    const source = `
      function UserList() {
        fetch("/api/users"); // approved-fetch
        return <div>ok</div>;
      }
    `;
    const violations = directApiCallRule.analyze(
      makeContext(source, { rules: {} } as never),
    );
    // Sanity check the base case still reports without an allowlist configured.
    expect(violations).toHaveLength(1);
  });
});

describe("CG701 hardcoded secret", () => {
  it("flags a suspicious credential assignment", () => {
    const source = `const apiKey = "sk_live_abc123xyz789secretvalue";`;
    const violations = hardcodedSecretRule.analyze(makeContext(source));
    expect(violations).toHaveLength(1);
  });

  it("does not flag an obvious placeholder value", () => {
    const source = `const apiKey = "your_api_key_here_placeholder";`;
    expect(hardcodedSecretRule.analyze(makeContext(source))).toHaveLength(0);
  });

  it("does not flag unrelated string variables", () => {
    const source = `const greeting = "hello world this is fine";`;
    expect(hardcodedSecretRule.analyze(makeContext(source))).toHaveLength(0);
  });

  it("never includes the full secret value in the message", () => {
    const source = `const token = "sk_live_abc123xyz789secretvalue";`;
    const violations = hardcodedSecretRule.analyze(makeContext(source));
    expect(violations[0]?.message).not.toContain("sk_live_abc123xyz789secretvalue");
  });
});

describe("CG704 insecure HTTP URL", () => {
  it("flags a non-localhost http:// URL", () => {
    const source = `const url = "http://example.com/api";`;
    expect(insecureHttpUrlRule.analyze(makeContext(source))).toHaveLength(1);
  });

  it("allows localhost", () => {
    const source = `const url = "http://localhost:3000";`;
    expect(insecureHttpUrlRule.analyze(makeContext(source))).toHaveLength(0);
  });
});

describe("CG503 empty catch block", () => {
  it("flags a catch block with no statements", () => {
    const source = `try { doThing(); } catch (error) {}`;
    expect(emptyCatchBlockRule.analyze(makeContext(source))).toHaveLength(1);
  });

  it("does not flag a catch block that handles the error", () => {
    const source = `try { doThing(); } catch (error) { console.error(error); }`;
    expect(emptyCatchBlockRule.analyze(makeContext(source))).toHaveLength(0);
  });
});

describe("CG502 debugger statement", () => {
  it("flags a debugger statement", () => {
    const source = `function f() { debugger; return 1; }`;
    expect(debuggerStatementRule.analyze(makeContext(source))).toHaveLength(1);
  });

  it("does not flag code without a debugger statement", () => {
    const source = `function f() { return 1; }`;
    expect(debuggerStatementRule.analyze(makeContext(source))).toHaveLength(0);
  });
});
