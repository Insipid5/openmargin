import type { AccountKey, MonthlyPnl } from "@/lib/cost-rules-data";

/*
 * Monthly P&L for the accountant: a plain table, and the month as one balanced journal entry in the
 * import formats of QuickBooks Online and Xero. Columns and default accounts: docs/cost-rules.md.
 *
 * The journal books the month's management P&L against one clearing account: revenue is credited,
 * costs are debited, and the clearing line takes the difference (the net profit). Account names and
 * codes are defaults from the two products' standard charts of accounts; rename them in the file, or
 * map them on import, to match your own chart.
 */

export const ACCOUNTS: Record<AccountKey, { qbo: string; xero: string; label: string }> = {
  sales: { qbo: "Sales", xero: "200", label: "Sales" },
  shipping_income: { qbo: "Shipping Income", xero: "260", label: "Shipping income" },
  discounts: { qbo: "Discounts given", xero: "200", label: "Discounts" },
  refunds: { qbo: "Refunds", xero: "200", label: "Refunds" },
  cogs: { qbo: "Cost of Goods Sold", xero: "310", label: "Cost of goods sold" },
  freight: { qbo: "Shipping, Freight & Delivery", xero: "425", label: "Freight and courier" },
  merchant_fees: { qbo: "Bank Charges & Fees", xero: "404", label: "Merchant fees" },
  marketplace_fees: { qbo: "Commissions & fees", xero: "404", label: "Marketplace fees" },
  advertising: { qbo: "Advertising & Marketing", xero: "400", label: "Advertising" },
  expenses: { qbo: "Other Business Expenses", xero: "429", label: "Operating expenses" },
  clearing: { qbo: "OpenMargin Clearing", xero: "OMCLEAR", label: "Clearing (net profit)" },
};

export const PLAIN_COLUMNS = ["Month", "Section", "Line", "Amount", "Currency"] as const;
export const QBO_COLUMNS = ["Journal No", "Journal Date", "Account Name", "Debits", "Credits", "Description", "Name", "Currency Code"] as const;
export const XERO_COLUMNS = ["*Narration", "*Date", "Description", "*AccountCode", "*TaxRate", "*Amount", "TrackingName1", "TrackingOption1", "TrackingName2", "TrackingOption2"] as const;

const r2 = (n: number) => Math.round(n * 100) / 100;
const cents = (n: number) => Math.round(n * 100);

/** The plain P&L table: one row per line, results and memo lines included. Amounts are numbers (CSV cells never start with a quote mark). */
export function plainRows(p: MonthlyPnl): (string | number)[][] {
  return [
    [...PLAIN_COLUMNS],
    ...p.lines.map((l) => [p.month, l.section, l.line, l.line === "Orders" ? l.amount : r2(l.amount), l.line === "Orders" ? "" : p.currency]),
    ...p.taxByCountry.map((t) => [p.month, "Memo", `Tax ${t.country}: collected ${t.collected.toFixed(2)}, refunded ${t.refunded.toFixed(2)}`, r2(t.collected - t.refunded), p.currency]),
  ];
}

export interface JournalLine {
  account: AccountKey;
  description: string;
  /** Positive: debit. Negative: credit. Whole cents. */
  cents: number;
}

/**
 * The month as journal lines that balance to zero: each P&L line with an account (revenue as a credit,
 * a cost as a debit; a negative revenue line such as discounts becomes a debit), then the clearing line.
 */
export function journalLines(p: MonthlyPnl): JournalLine[] {
  const out: JournalLine[] = [];
  for (const l of p.lines) {
    if (!l.account || l.section === "Result" || l.section === "Memo") continue;
    const c = cents(l.amount);
    if (c === 0) continue;
    // P&L sign: + adds to profit (credit), − takes away (debit). Journal sign: + debit, − credit.
    out.push({ account: l.account, description: l.line, cents: -c });
  }
  const balance = out.reduce((n, l) => n + l.cents, 0);
  if (balance !== 0) out.push({ account: "clearing", description: `Net profit ${p.month}${p.partial ? " (month to date)" : ""}`, cents: -balance });
  return out;
}

const narration = (p: MonthlyPnl) => `OpenMargin P&L ${p.month}${p.partial ? " (to " + p.range.to + ")" : ""}`;

/** QuickBooks Online "Import journal entries" layout: one journal, debits and credits in separate columns. */
export function quickbooksRows(p: MonthlyPnl): (string | number)[][] {
  const no = `OM-${p.month}`;
  return [
    [...QBO_COLUMNS],
    ...journalLines(p).map((l) => [
      no,
      p.range.to,
      ACCOUNTS[l.account].qbo,
      l.cents > 0 ? l.cents / 100 : "",
      l.cents < 0 ? -l.cents / 100 : "",
      `${narration(p)}: ${l.description}`,
      "",
      p.currency,
    ]),
  ];
}

/** Xero "Import manual journals" layout: one amount column, debits positive and credits negative. */
export function xeroRows(p: MonthlyPnl, taxRate = "Tax Exempt"): (string | number)[][] {
  return [
    [...XERO_COLUMNS],
    ...journalLines(p).map((l) => [narration(p), p.range.to, l.description, ACCOUNTS[l.account].xero, taxRate, l.cents / 100, "", "", "", ""]),
  ];
}
