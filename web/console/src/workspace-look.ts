// How a workspace is drawn: an icon from the console's own set and a colour from a palette. The contract takes any
// lower-case icon name and #rrggbb colour (display only), so the table draws only the ones it knows and shows the rest
// as nothing; the form offers these.
export const workspaceIcons = [
  "key",
  "cube",
  "grid",
  "chart",
  "shield",
  "card",
  "sliders",
  "list",
  "monitor",
  "lock",
] as const;
export type WorkspaceIcon = (typeof workspaceIcons)[number];

export const workspaceColors = [
  { name: "blue", value: "#3366ff" },
  { name: "green", value: "#1f9d55" },
  { name: "amber", value: "#d98e04" },
  { name: "red", value: "#d64545" },
  { name: "purple", value: "#7c4dff" },
  { name: "teal", value: "#0d9488" },
  { name: "pink", value: "#d6409f" },
  { name: "gray", value: "#6b7280" },
] as const;

export function knownIcon(name: string | undefined): WorkspaceIcon | undefined {
  return workspaceIcons.find((icon) => icon === name);
}

export function knownColor(value: string | undefined): string | undefined {
  return workspaceColors.find((color) => color.value === value)?.value;
}
