// What the build's files must be for the program to serve them as docs/frontend.md「工程要求」 says: every file under
// assets/ carries a content hash in its name (the program caches exactly those for a year and sends everything else
// uncached, internal/platform/webui/webui.go), and the entry page and styles name no resource of another origin, so
// the app works where only this program is reachable. budget.ts runs both on each built app, after `pnpm build`.

// The program's rule for a file that may be cached for good, kept the same as `hashed` in webui.go.
const hashed = /^assets\/.+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/;

// unhashed returns the files (relative to dist, with "/" separators) under assets/ the program would not cache.
export function unhashed(files: string[]) {
  return files.filter((file) => file.startsWith("assets/") && !hashed.test(file));
}

const foreign = [
  /\b(?:src|href)\s*=\s*["'](?:https?:)?\/\//g,
  /url\(\s*["']?(?:https?:)?\/\//g,
  /@import\s+["']?(?:https?:)?\/\//g,
];

// foreignReferences returns the references in an HTML or CSS text that point at another origin.
export function foreignReferences(text: string) {
  return foreign.flatMap((pattern) => [...text.matchAll(pattern)].map(([found = ""]) => found));
}
