import type { ReactNode } from "react";
import s from "./model-mark.module.css";
import { Mono } from "./mono";

// ModelMark is a model in a list as the admin boards draw one (.admdl): its square, then its slug in the mono face, with
// the tags that mark it after.
export function ModelMark({ slug, tags }: { slug: string; tags?: ReactNode }) {
  return (
    <span className={s.model}>
      <i aria-hidden="true" />
      <Mono>{slug}</Mono>
      {tags}
    </span>
  );
}
