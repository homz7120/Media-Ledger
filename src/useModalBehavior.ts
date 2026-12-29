import { useEffect, useRef, type MutableRefObject } from "react";

let openModalCount = 0;
let previousBodyOverflow = "";
const modalEscapeStack: Array<MutableRefObject<() => void>> = [];

function handleGlobalModalKeyDown(event: KeyboardEvent): void {
  if (event.key !== "Escape" || modalEscapeStack.length === 0) return;
  event.preventDefault();
  const top = modalEscapeStack[modalEscapeStack.length - 1];
  top.current();
}

export interface UseModalBehaviorOptions {
  lockScroll?: boolean;
}

/**
 * Shared modal behavior hook:
 * - Ref-counted body scroll lock so nested modals never unlock scrolling prematurely.
 * - LIFO Escape key stack so pressing Escape closes only the topmost open modal.
 */
export function useModalBehavior(
  isOpen: boolean,
  onClose: () => void,
  options: UseModalBehaviorOptions = {}
): void {
  const { lockScroll = true } = options;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || !lockScroll || typeof document === "undefined") return;

    if (openModalCount === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    openModalCount += 1;

    return () => {
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        document.body.style.overflow = previousBodyOverflow;
      }
    };
  }, [isOpen, lockScroll]);

  useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;

    if (modalEscapeStack.length === 0) {
      window.addEventListener("keydown", handleGlobalModalKeyDown);
    }
    modalEscapeStack.push(onCloseRef);

    return () => {
      const idx = modalEscapeStack.lastIndexOf(onCloseRef);
      if (idx !== -1) {
        modalEscapeStack.splice(idx, 1);
      }
      if (modalEscapeStack.length === 0) {
        window.removeEventListener("keydown", handleGlobalModalKeyDown);
      }
    };
  }, [isOpen]);
}
