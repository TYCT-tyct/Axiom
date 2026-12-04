import { readStored, writeStored } from "@axiom/ui";
import { useSyncExternalStore } from "react";

// The models picked for comparing: the list's tick boxes, the model page's 加入对比 and the compare page all read and
// change this one set, which outlives the page (localStorage), so a model picked on one page is still picked on the
// next document. At most compareLimit ids, in the order they were picked; storage that cannot be read reads as none
// picked, and one that cannot be written keeps the pick for this document only.
export const compareLimit = 4;
export const comparePath = "/models/compare";

const key = "axiom.compare";
const changed = "axiom:compare";
let memory: string[] | undefined;
// The last text read and the list made of it, so a render that reads an unchanged store gets the same array.
let read: { text: string | null; ids: string[] } = { text: null, ids: [] };

function parse(text: string | null): string[] {
  try {
    const value: unknown = JSON.parse(text ?? "[]");
    if (!Array.isArray(value)) return [];
    const ids = value.filter((id): id is string => typeof id === "string" && id !== "");
    return [...new Set(ids)].slice(0, compareLimit);
  } catch {
    return [];
  }
}

export function readCompare(): string[] {
  if (memory) return memory;
  const text = readStored(key);
  if (text !== read.text) read = { text, ids: parse(text) };
  return read.ids;
}

export function setCompare(ids: readonly string[]) {
  const next = [...new Set(ids)].slice(0, compareLimit);
  const text = JSON.stringify(next);
  writeStored(key, text);
  // a store that refused the write keeps the pick in memory until the document closes
  memory = readStored(key) === text ? undefined : next;
  window.dispatchEvent(new Event(changed));
}

// toggleCompare adds a model that is not picked, or takes out one that is; a fifth is refused and says so.
export function toggleCompare(id: string): "added" | "removed" | "full" {
  const ids = readCompare();
  if (ids.includes(id)) {
    setCompare(ids.filter((one) => one !== id));
    return "removed";
  }
  if (ids.length >= compareLimit) return "full";
  setCompare([...ids, id]);
  return "added";
}

export const clearCompare = () => setCompare([]);

function subscribe(notify: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) notify();
  };
  window.addEventListener(changed, notify);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(changed, notify);
    window.removeEventListener("storage", onStorage);
  };
}

// useCompare is the picked ids, following every change, from this document or another tab.
export function useCompare(): string[] {
  return useSyncExternalStore(subscribe, readCompare, () => []);
}
