import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Panel, PanelHeader } from "@/components/ui/panel";
import type { PixelWarning } from "@/lib/attribution/health";

/** The pixel's data-health warnings as a panel; nothing when all is well. */
export function PixelWarnings({ warnings, setupLink = true, title = "Pixel health" }: { warnings: PixelWarning[]; setupLink?: boolean; title?: string }) {
  if (warnings.length === 0) return null;
  return (
    <Panel data-testid="pixel-warnings">
      <PanelHeader
        title={title}
        description="What could make attribution wrong or empty."
        actions={
          setupLink ? (
            <Link href="/attribution/pixel" className="text-[13px] font-medium text-profit hover:underline">
              Pixel setup
            </Link>
          ) : null
        }
      />
      <ul className="border-t border-border text-[13px]">
        {warnings.map((w) => (
          <li key={w.title} className="grid gap-1 border-t border-border px-5 py-3 first:border-t-0 sm:grid-cols-[auto_1fr] sm:gap-3">
            <span>
              <Badge tone={w.tone}>{w.tone === "danger" ? "Fix" : "Check"}</Badge>
            </span>
            <span>
              <span className="font-medium text-fg">{w.title}</span>
              <span className="block text-fg-2">{w.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
