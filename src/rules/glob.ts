/**
 * Minimal glob matcher supporting `*` (any chars except /) and `**` (any
 * chars including /). Deliberately small: architecture rules only need
 * directory-style boundary patterns like "src/components/**".
 */
function globToRegExp(pattern: string): RegExp {
  let out = "^";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "*") {
      if (pattern[i + 1] === "*") {
        out += ".*";
        i++;
        // consume an optional following slash so "**/x" also matches "x"
        if (pattern[i + 1] === "/") i++;
      } else {
        out += "[^/]*";
      }
    } else if (".+^${}()|[]\\".includes(c!)) {
      out += `\\${c}`;
    } else {
      out += c;
    }
  }
  out += "$";
  return new RegExp(out);
}

export function matchesGlob(relativePath: string, pattern: string): boolean {
  const normalized = relativePath.replace(/\\/g, "/").replace(/^\.\//, "");
  const normalizedPattern = pattern.replace(/\\/g, "/").replace(/^\.\//, "");
  return globToRegExp(normalizedPattern).test(normalized);
}
