import type { ReactNode } from "react";
import s from "./discover-board.module.css";
import { MakerMark, MeterBar } from "./models-board";
import { Tag } from "./tag";

type Pick = { key: string; mark: string; name: string; value: string; href: string };

// DiscoverTop is the head of the 发现 page: the model used most this week with the first four as bars, and beside it
// the four picks (最划算, 最快, 最强开源, 最强编程). A pick without a source has no model: it says 待定 and why.
export function DiscoverTop({
  title,
  lede,
  leaders,
  tiles,
}: {
  title: string;
  lede: string;
  leaders: readonly (Pick & { ratio: number })[];
  tiles: readonly {
    key: string;
    label: string;
    pick?: Pick & { sub: string };
    pending?: { tag: string; text: string };
  }[];
}) {
  return (
    <div className={s.top}>
      <div className={s.hero}>
        <h2 className={s.heroTitle}>{title}</h2>
        <p className={s.heroLede}>{lede}</p>
        <ol className={s.heroList}>
          {leaders.map((leader, i) => (
            <li key={leader.key} className={s.heroItem}>
              <a className={s.heroRow} href={leader.href}>
                <span className={s.rank}>{i + 1}</span>
                <MakerMark name={leader.mark} />
                <span className={s.strong}>{leader.name}</span>
                <span className={s.heroBar}>
                  <MeterBar ratio={leader.ratio} order={i} />
                </span>
                <span className={s.num}>{leader.value}</span>
              </a>
            </li>
          ))}
        </ol>
      </div>
      <div className={s.tiles}>{tiles.map((tile) => tileOf(tile))}</div>
    </div>
  );
}

function tileOf(tile: {
  key: string;
  label: string;
  pick?: Pick & { sub: string };
  pending?: { tag: string; text: string };
}): ReactNode {
  if (!tile.pick) {
    return (
      <div key={tile.key} className={s.tile}>
        <span className={s.tileLabel}>{tile.label}</span>
        <span className={s.tilePending}>
          <Tag>{tile.pending?.tag}</Tag>
        </span>
        <span className={s.tileValue} />
        <span className={s.tileSub}>{tile.pending?.text}</span>
      </div>
    );
  }
  return (
    <a key={tile.key} className={s.tile} href={tile.pick.href}>
      <span className={s.tileLabel}>{tile.label}</span>
      <span className={s.tileModel}>
        <MakerMark name={tile.pick.mark} />
        <span className={s.strong}>{tile.pick.name}</span>
      </span>
      <strong className={s.tileValue}>{tile.pick.value}</strong>
      <span className={s.tileSub}>{tile.pick.sub}</span>
    </a>
  );
}

// DiscoverRow is one row of four models under a 发现 heading, each a card linking to its page.
export function DiscoverRow({ label, picks }: { label: string; picks: readonly Pick[] }) {
  return (
    <ul className={s.row} aria-label={label}>
      {picks.map((pick) => (
        <li key={pick.key}>
          <a className={s.mini} href={pick.href}>
            <MakerMark name={pick.mark} />
            <span className={s.miniText}>
              <span className={s.strong}>{pick.name}</span>
              <span className={s.miniValue}>{pick.value}</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
