import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

const SLACK_PX = 36;

function isAtBottom(el: HTMLElement): boolean {
  return el.scrollTop + el.clientHeight >= el.scrollHeight - SLACK_PX;
}

/**
 * Tail behaviour for a growing list.
 * At the bottom: follow new rows. Scrolled away: hold position exactly and count what arrived.
 */
export function useFollowTail(ref: RefObject<HTMLElement | null>, len: number, live: boolean, resetKey: number) {
  const atBottom = useRef(false);
  const prevLen = useRef(len);
  const [unseen, setUnseen] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      atBottom.current = isAtBottom(el);
      if (atBottom.current) setUnseen(0);
    };
    atBottom.current = isAtBottom(el);
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [ref]);

  // A new search starts a new list: forget what was unseen (adjusting state during render, not in an effect).
  const [listKey, setListKey] = useState(resetKey);
  if (listKey !== resetKey) {
    setListKey(resetKey);
    setUnseen(0);
  }
  useLayoutEffect(() => {
    prevLen.current = len;
    const el = ref.current;
    if (el) atBottom.current = isAtBottom(el);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  useLayoutEffect(() => {
    const added = len - prevLen.current;
    prevLen.current = len;
    if (added <= 0 || !live) return;
    const el = ref.current;
    if (!el) return;
    if (atBottom.current) el.scrollTop = el.scrollHeight;
    else setUnseen((u) => u + added);
  }, [len, live, ref]);

  const jumpToLatest = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    atBottom.current = true;
    setUnseen(0);
  }, [ref]);

  return { unseen, jumpToLatest };
}
