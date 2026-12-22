import clsx from 'clsx';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from '@/shared/ui';
import styles from './registry.module.scss';

type Props = {
  /** The column's name: «Фільтр: Тип обʼєкта». */
  label: string;
  /** Something is set: the button is marked. */
  active: boolean;
  /** The filter's fields; `close` returns focus to the button. */
  children: (close: () => void) => ReactNode;
};

/** Without the popover API an element with `popover` stays hidden: then it is a plain box. */
const POPOVER = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;

const GAP = 4;
const EDGE = 8;

/** Lines the panel up with its button: under it, or over it where there is no room below. */
function place(panel: HTMLElement, button: HTMLElement) {
  const rect = button.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const left = Math.min(rect.left, clientWidth - panel.offsetWidth - EDGE);
  const roomBelow = clientHeight - rect.bottom;
  const above = roomBelow < panel.offsetHeight + GAP + EDGE && rect.top > roomBelow;
  panel.style.left = `${Math.max(EDGE, left)}px`;
  panel.style.top = `${above ? rect.top - panel.offsetHeight - GAP : rect.bottom + GAP}px`;
}

/**
 * The filter button of a registry column's header (2026-12-13) and its panel. The panel is put
 * in <body> as a manual popover: the table's scrolling box would cut it, the header is
 * draggable (text in its inputs could not be selected), and the top layer is above the sticky
 * bar. It follows the button when the page or the table scrolls, or the window changes size
 * (a phone's keyboard opening). Escape, a click outside or focus leaving it close it.
 */
export function ColumnFilter({ label, active, children }: Props) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const close = useCallback((returnFocus = false) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }, []);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const button = buttonRef.current;
    if (!open || !panel || !button) return;
    if (POPOVER) panel.showPopover();
    place(panel, button);
    (
      panel.querySelector<HTMLElement>('input:checked') ??
      panel.querySelector<HTMLElement>('input, select, button')
    )?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) =>
      target instanceof Node &&
      (!!panelRef.current?.contains(target) || !!buttonRef.current?.contains(target));
    const onPointer = (event: PointerEvent) => {
      if (!inside(event.target)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close(true);
    };
    // The panel is fixed in place: when the page or the table moves, it follows the button.
    const follow = (event: Event) => {
      const panel = panelRef.current;
      const button = buttonRef.current;
      if (panel && button && event.target !== panel) place(panel, button);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
    };
  }, [open, close]);

  const name = `Фільтр: ${label}`;
  return (
    <>
      <IconButton
        ref={buttonRef}
        icon="filter"
        label={active ? `${name} (задано)` : name}
        className={clsx(styles.filterButton, active && styles.filterActive)}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
      />
      {open &&
        createPortal(
          <div
            ref={panelRef}
            id={panelId}
            popover={POPOVER ? 'manual' : undefined}
            role="dialog"
            aria-label={name}
            className={styles.filterPanel}
            onBlur={(event) => {
              // Tab past the last field: the panel is left behind, so it closes.
              // (Back to its button: the button's own click decides.)
              const to = event.relatedTarget;
              if (to && !event.currentTarget.contains(to) && to !== buttonRef.current) close();
            }}
          >
            {children(() => close(true))}
          </div>,
          document.body,
        )}
    </>
  );
}
