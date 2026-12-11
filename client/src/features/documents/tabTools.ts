import { createContext } from 'react';

/**
 * Where a tab puts what concerns all its documents — «Скасовано», ‹ 2 з 3 ›, ＋: a strip between
 * the card's tabs and the panel (2026-12-11), there on every tab, so no tab's data moves.
 * Without it (outside the card) they stay at the tab's top.
 */
export const TabToolsContext = createContext<HTMLElement | null>(null);
