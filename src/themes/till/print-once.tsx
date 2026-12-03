"use client";

import { useEffect } from "react";
import { brand } from "@/config/brand";

const KEY = `${brand.slug}-printed`;

/** Marks the receipt as printed for this browser session once the print-in has played. */
export function PrintOnce() {
  useEffect(() => {
    const html = document.documentElement;
    if (html.hasAttribute("data-printed")) return;
    const done = () => {
      try {
        sessionStorage.setItem(KEY, "1");
      } catch {
        // Private mode without storage: it prints again next time, which is harmless.
      }
      html.setAttribute("data-printed", "");
    };
    const t = window.setTimeout(done, 1500);
    return () => window.clearTimeout(t);
  }, []);
  return null;
}
