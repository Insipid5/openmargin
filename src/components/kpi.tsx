import type { KpiItem } from "@/themes/slot-types";
import { themeSlots } from "@/themes/slots";

export { Delta } from "./delta";

export type KpiProps = KpiItem;

/** The headline figures of a page, drawn by the theme's KpiGrid slot (Till: ticket stubs). */
export async function KpiGrid({ items, className }: { items: KpiItem[]; className?: string }) {
  const { KpiGrid: Grid } = await themeSlots();
  return <Grid items={items} className={className} />;
}
