import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { SettingKey } from "./settings-registry";

// What the side column of a settings page (settings-layout.tsx) knows of the page's cards: each card tells its title and
// a note on its state, and each row of a card tells which setting it is, so the column can list the cards, count their
// rows and the drafts in them without the page saying it twice.
export type CardInfo = { id: string; title: string; note?: string };

export type Cards = {
  card: (info: CardInfo) => () => void;
  row: (card: string, key: SettingKey) => () => void;
};

export const CardsContext = createContext<Cards | undefined>(undefined);
// The card the row being drawn is in.
export const CardIdContext = createContext<string | undefined>(undefined);

export function useCardRegistration(info: CardInfo) {
  const cards = useContext(CardsContext);
  const { id, title, note } = info;
  useEffect(() => cards?.card({ id, title, note }), [cards, id, title, note]);
}

export function useRowRegistration(key: SettingKey) {
  const cards = useContext(CardsContext);
  const card = useContext(CardIdContext);
  useEffect(() => (cards && card ? cards.row(card, key) : undefined), [cards, card, key]);
}

// Cards come up as the page's data arrives, so they are put in the order they stand in on the page, not the order they
// registered in.
function inPageOrder(a: CardInfo, b: CardInfo): number {
  const [first, second] = [document.getElementById(a.id), document.getElementById(b.id)];
  if (!first || !second) return 0;
  return first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

// useCardRegistry holds what the cards and rows of a page told, for its side column.
export function useCardRegistry() {
  const [cards, setCards] = useState<readonly CardInfo[]>([]);
  const [rows, setRows] = useState<ReadonlyMap<SettingKey, string>>(new Map());
  const registry = useMemo<Cards>(
    () => ({
      card: (info) => {
        setCards((now) => [...now.filter((card) => card.id !== info.id), info].sort(inPageOrder));
        return () => setCards((now) => now.filter((card) => card.id !== info.id));
      },
      row: (card, key) => {
        setRows((now) => (now.get(key) === card ? now : new Map(now).set(key, card)));
        return () =>
          setRows((now) => {
            if (now.get(key) !== card) return now;
            const next = new Map(now);
            next.delete(key);
            return next;
          });
      },
    }),
    [],
  );
  return { cards, rows, registry };
}
