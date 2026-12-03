import type { Metadata, Viewport } from "next";
import { SkewListener } from "@/components/update-reload";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { brand } from "@/config/brand";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { currentTheme } from "@/themes/server";
import "./globals.css";

/*
 * Theme fonts (OFL-1.1, licences next to the files in src/themes/fonts). Each theme's
 * tokens pick from these variables; fonts a theme does not use are never downloaded.
 */
const bricolage = localFont({
  src: "../themes/fonts/BricolageGrotesque-var.woff2",
  variable: "--font-bricolage",
  weight: "200 800",
  display: "swap",
  declarations: [{ prop: "font-stretch", value: "75% 100%" }],
});
const spaceMono = localFont({
  src: [
    { path: "../themes/fonts/SpaceMono-400.woff2", weight: "400" },
    { path: "../themes/fonts/SpaceMono-700.woff2", weight: "700" },
  ],
  variable: "--font-space-mono",
  display: "swap",
});

const onest = localFont({ src: "../themes/fonts/Onest-var.woff2", variable: "--font-onest", weight: "100 900", display: "swap", preload: false });
const geist = localFont({ src: "../themes/fonts/Geist-var.woff2", variable: "--font-geist", weight: "100 900", display: "swap", preload: false });
const geistMono = localFont({ src: "../themes/fonts/GeistMono-var.woff2", variable: "--font-geist-mono", weight: "100 900", display: "swap", preload: false });
/** Doto with its rounded dots fixed (ROND=100), weights 500–900: Meter's dot-matrix screen. */
const doto = localFont({ src: "../themes/fonts/Doto-round-var.woff2", variable: "--font-doto", weight: "500 900", display: "swap", preload: false });
const fontVars = [bricolage, spaceMono, onest, geist, geistMono, doto].map((f) => f.variable).join(" ");

export const metadata: Metadata = {
  title: { default: brand.name, template: `%s · ${brand.name}` },
  description: brand.description,
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#e7eaf3" },
    { media: "(prefers-color-scheme: dark)", color: "#070b24" },
  ],
};

/** The Overview receipt prints once per browser session; later visits show it printed. */
const printedScript = `try{if(sessionStorage.getItem("${brand.slug}-printed"))document.documentElement.setAttribute("data-printed","")}catch(e){}`;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { theme, mode, instance } = await currentTheme();
  return (
    <html lang="en" data-theme={theme} data-mode={mode} suppressHydrationWarning className={fontVars}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: printedScript }} />
      </head>
      <body>
        <ThemeProvider initial={{ theme, mode, instance }}>{children}</ThemeProvider>
        <SkewListener />
      </body>
    </html>
  );
}
