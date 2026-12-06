import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// docs/frontend.md:231 keeps the optimized renderers alongside the designer's references for cell-by-cell comparison.
export function productEngine(name: string, raw: string): string {
  if (name !== "ocean-orig" && name !== "login-ui") return raw;
  const directory = mkdtempSync(join(tmpdir(), "axiom-engine-"));
  const file = join(directory, `${name}.js.txt`);
  try {
    writeFileSync(file, raw);
    execFileSync("git", ["apply", "--no-index", join(import.meta.dirname, "engine-patches", `${name}.patch`)], {
      cwd: directory,
    });
    return readFileSync(file, "utf8");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
