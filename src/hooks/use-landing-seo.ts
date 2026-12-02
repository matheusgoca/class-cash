import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { applyLandingPageSeo } from "@/lib/seo";

/** Título, canonical e noindex das páginas públicas da landing (ver src/lib/seo.ts). */
export function useLandingSeo(): void {
  const { pathname } = useLocation();
  useEffect(() => applyLandingPageSeo(document, pathname), [pathname]);
}
