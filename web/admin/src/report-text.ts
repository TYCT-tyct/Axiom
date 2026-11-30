// The text a report puts on the clipboard (adA_report): the facts that go along, one a line, then what the person was
// doing when there is something written. There is no report API; the copy is the action.
export function reportText(
  rows: readonly (readonly [label: string, value: string])[],
  noteLabel: string,
  note: string,
) {
  const lines = rows.map(([label, value]) => `${label}：${value}`);
  const said = note.trim();
  return (said ? [...lines, `${noteLabel}：${said}`] : lines).join("\n");
}
