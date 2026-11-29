/**
 * Production bundle hygiene for Admin Command: when built with VITE_API_URL, zero runtime code from
 * `@synan/mock` may be imported outside the explicit mock-only adapters (`live/mock-backend.ts` and
 * the mock branch in `desk/desk-api.ts`). Type-only imports are erased at build time and allowed.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { slugify } from "../src/kit/slug";

const SRC = path.resolve(import.meta.dirname, "../src");
const ALLOWED_RUNTIME_MOCK_FILES = new Set(["live/mock-backend.ts", "desk/desk-api.ts"]);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe("admin production bundle isolation from @synan/mock", () => {
  it("contains no runtime value imports from @synan/mock outside mock-only adapters", () => {
    const violations: string[] = [];
    // Anchor at line start and disallow `;` so a preceding value import cannot span into a later `import type`.
    const importRe = /^[ \t]*import\s+(?!type\b)([^;]*?)\s+from\s+["']@synan\/mock(?:\/[^"']*)?["']/gm;
    const bareRe = /^[ \t]*import\s+["']@synan\/mock(?:\/[^"']*)?["']/gm;
    const dynamicRe = /import\(\s*["']@synan\/mock(?:\/[^"']*)?["']\s*\)/g;

    for (const file of walk(SRC)) {
      const rel = path.relative(SRC, file).replace(/\\/g, "/");
      if (ALLOWED_RUNTIME_MOCK_FILES.has(rel)) continue;
      const text = fs.readFileSync(file, "utf8");
      for (const m of text.matchAll(importRe)) {
        // Check if every specifier inside `{ ... }` is prefixed with `type `.
        const clause = m[1]!.trim();
        const named = /^\{([\s\S]*)\}$/.exec(clause);
        if (named) {
          const specs = named[1]!.split(",").map((s) => s.trim()).filter(Boolean);
          if (specs.every((s) => /^type\s+/.test(s))) continue;
        }
        violations.push(`${rel}: ${m[0].replace(/\s+/g, " ")}`);
      }
      for (const m of text.matchAll(bareRe)) {
        violations.push(`${rel}: ${m[0].trim()}`);
      }
      for (const m of text.matchAll(dynamicRe)) {
        violations.push(`${rel}: ${m[0]}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("slugify normalises event titles to contract-valid slugs", () => {
    expect(slugify("Founders Forum 2027")).toBe("founders-forum-2027");
    expect(slugify("  Café & Co. — Kampala!  ")).toBe("cafe-co-kampala");
    expect(slugify("a".repeat(95)).length).toBeLessThanOrEqual(80);
  });
});
