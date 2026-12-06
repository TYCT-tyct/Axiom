import { SettingRow as Row } from "@axiom/ui";
import type { ComponentProps, ReactNode } from "react";

export function SettingsFrame({
  rail,
  railLabel,
  children,
}: {
  rail: ReactNode;
  railLabel: string;
  children: ReactNode;
}) {
  return (
    <div className="adsl">
      <div className="adslm">{children}</div>
      <aside className="adrail" aria-label={railLabel}>
        {rail}
      </aside>
    </div>
  );
}

export function AdminSegment<V extends string>({
  label,
  value,
  options,
  preset,
  onChange,
}: {
  preset?: boolean;
  label: string;
  value: V;
  options: readonly { label: string; value: V }[];
  onChange: (value: V) => void;
}) {
  const index = options.findIndex((option) => option.value === value);
  return (
    <div
      className={preset ? "qseg adpseg" : "qseg adseg"}
      role="radiogroup"
      aria-label={label}
      style={{ "--n": options.length, "--i": Math.max(0, index) } as React.CSSProperties}
      onKeyDown={(event) => {
        const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!by) return;
        event.preventDefault();
        const next = (index + by + options.length) % options.length;
        event.currentTarget.querySelectorAll("button")[next]?.focus();
        const option = options[next];
        if (option) onChange(option.value);
      }}
    >
      <i aria-hidden="true" />
      {options.map((option, i) => (
        // biome-ignore lint/a11y/useSemanticElements: AxAdmin draws each radio as a button in a roving group.
        <button
          type="button"
          key={option.value}
          role="radio"
          aria-checked={i === index}
          tabIndex={i === Math.max(0, index) ? 0 : -1}
          className={i === index ? "on" : undefined}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

const rowDesign = {
  root: "adrow",
  dirty: "adch",
  flash: "adflash",
  wrap: "adwrap",
  mark: "admod",
  reset: "adrst",
  meta: "admeta",
};

export function SettingRow(props: Omit<ComponentProps<typeof Row>, "design">) {
  return <Row {...props} design={rowDesign} />;
}
