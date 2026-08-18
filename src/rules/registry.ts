import type { Rule } from "./types.js";
import {
  highComplexityRule,
  largeFunctionRule,
  deepNestingRule,
  tooManyParametersRule,
} from "./complexity/function-rules.js";
import { largeClassRule, tooManyMethodsRule } from "./complexity/class-rules.js";
import { duplicateCodeRule } from "./duplication/duplicate-code.js";
import {
  largeComponentRule,
  tooManyUseEffectsRule,
  directApiCallRule,
  excessivePropsRule,
} from "./react/react-rules.js";
import { businessLogicInJsxRule } from "./react/business-logic-in-jsx.js";
import {
  noExplicitAnyRule,
  nonNullAssertionRule,
  unsafeTypeAssertionRule,
  unusedExportRule,
} from "./typescript/typescript-rules.js";
import {
  consoleLogRule,
  debuggerStatementRule,
  emptyCatchBlockRule,
  swallowedErrorRule,
} from "./javascript/javascript-rules.js";
import {
  hardcodedSecretRule,
  potentialXssRule,
  sqlInjectionRule,
  insecureHttpUrlRule,
} from "./security/security-rules.js";
import {
  todoFixmeRule,
  commentedOutCodeRule,
  magicNumberRule,
  hardcodedUrlRule,
} from "./general/general-rules.js";
import { missingTestsRule } from "./general/missing-tests.js";

/** Every built-in rule CodeGuard ships with. Architecture rules (user-defined) are added dynamically per-project. */
export const BUILT_IN_RULES: Rule[] = [
  // Complexity
  highComplexityRule,
  largeFunctionRule,
  deepNestingRule,
  tooManyParametersRule,
  largeClassRule,
  tooManyMethodsRule,

  // Duplication
  duplicateCodeRule,

  // React
  largeComponentRule,
  tooManyUseEffectsRule,
  directApiCallRule,
  businessLogicInJsxRule,
  excessivePropsRule,

  // TypeScript
  noExplicitAnyRule,
  nonNullAssertionRule,
  unsafeTypeAssertionRule,
  unusedExportRule,

  // JavaScript
  consoleLogRule,
  debuggerStatementRule,
  emptyCatchBlockRule,
  swallowedErrorRule,

  // Security
  hardcodedSecretRule,
  potentialXssRule,
  sqlInjectionRule,
  insecureHttpUrlRule,

  // General
  todoFixmeRule,
  commentedOutCodeRule,
  magicNumberRule,
  hardcodedUrlRule,
  missingTestsRule,
];

export function ruleById(id: string): Rule | undefined {
  return BUILT_IN_RULES.find((r) => r.id === id);
}
