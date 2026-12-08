import type { ReactNode } from "react";
import { Avatar } from "./avatar";
import named from "./named.module.css";

// Named is a list's first cell for a person or an account: its avatar, the name with the tags that mark it, and a second
// line under it (an email, a kind). lead takes the avatar's place for a row that is not someone: an alert's dot, or nothing for a source class.
export function Named({
  name,
  tags,
  sub,
  lead = <Avatar name={name} size="sm" />,
}: {
  name: string;
  tags?: ReactNode;
  sub?: ReactNode;
  lead?: ReactNode;
}) {
  return (
    <span className={named.named} data-named="">
      {lead}
      <span className={named.lines}>
        <span className={named.name}>
          {name}
          {tags}
        </span>
        {sub ? <span className={named.sub}>{sub}</span> : null}
      </span>
    </span>
  );
}
