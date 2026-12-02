import { useSyncExternalStore } from "react";

/** Resposta de uma media query CSS; sem `matchMedia` (ambiente de teste) responde false. */
export function useMediaQuery(query: string): boolean {
  const supported = typeof window !== "undefined" && typeof window.matchMedia === "function";
  return useSyncExternalStore(
    (onChange) => {
      if (!supported) return () => undefined;
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => supported && window.matchMedia(query).matches,
    () => false,
  );
}

/** Abaixo do breakpoint `sm` do Tailwind (640 px). */
export const NARROW_QUERY = "(max-width: 639px)";
