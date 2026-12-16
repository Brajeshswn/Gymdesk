export const toPaise = (rupees: number | string) => Math.round(Number(rupees) * 100);

export function inr(paise: number, opts: { decimals?: boolean } = {}): string {
  const r = paise / 100;
  return "₹" + r.toLocaleString("en-IN", {
    minimumFractionDigits: opts.decimals ? 2 : 0,
    maximumFractionDigits: opts.decimals ? 2 : 0,
  });
}

export type GstSplit = { taxable: number; cgst: number; sgst: number; igst: number; total: number };

/**
 * Split an amount into taxable value and GST.
 * Intra-state supply gets CGST + SGST (half each); inter-state gets IGST.
 * All values in paise; the parts always add up exactly to the total.
 */
export function gstSplit(amountPaise: number, rate: number, opts: { inclusive: boolean; interState: boolean }): GstSplit {
  let taxable: number, tax: number;
  if (opts.inclusive) {
    taxable = Math.round((amountPaise * 100) / (100 + rate));
    tax = amountPaise - taxable;
  } else {
    taxable = amountPaise;
    tax = Math.round((amountPaise * rate) / 100);
  }
  const total = taxable + tax;
  if (opts.interState) return { taxable, cgst: 0, sgst: 0, igst: tax, total };
  const cgst = Math.floor(tax / 2);
  return { taxable, cgst, sgst: tax - cgst, igst: 0, total };
}
