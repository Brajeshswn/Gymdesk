import { describe, expect, it } from "vitest";
import { gstSplit, inr } from "@/lib/money";
import { addDays, daysBetween, financialYear, today } from "@/lib/dates";
import { membershipStatus } from "@/lib/status";
import { can } from "@/lib/permissions";
import { fillTemplate, whatsappLink } from "@/lib/services/members";

describe("GST", () => {
  it("splits an inclusive price into taxable value plus CGST and SGST that add up exactly", () => {
    const g = gstSplit(150000, 18, { inclusive: true, interState: false });
    expect(g).toEqual({ taxable: 127119, cgst: 11440, sgst: 11441, igst: 0, total: 150000 });
  });
  it("uses IGST for another state", () => {
    const g = gstSplit(150000, 18, { inclusive: true, interState: true });
    expect(g.igst).toBe(22881);
    expect(g.cgst + g.sgst).toBe(0);
  });
  it("adds GST on top when prices exclude it", () => {
    expect(gstSplit(100000, 18, { inclusive: false, interState: false }).total).toBe(118000);
  });
  it("formats rupees the Indian way", () => {
    expect(inr(12345600)).toBe("₹1,23,456");
  });
});

describe("dates", () => {
  it("knows the Indian financial year", () => {
    expect(financialYear("2026-03-31")).toBe("25-26");
    expect(financialYear("2026-04-01")).toBe("26-27");
  });
  it("adds days across months and leap years", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(daysBetween("2026-12-16", "2027-01-15")).toBe(30);
  });
  it("uses India time for today", () => {
    expect(today("Asia/Kolkata", new Date("2026-12-16T20:00:00Z"))).toBe("2026-12-17");
  });
});

describe("membership status", () => {
  const t = "2026-12-16";
  it.each([
    [{ endDate: "2027-01-30", status: "active" }, "active"],
    [{ endDate: "2026-12-20", status: "active" }, "expiring"],
    [{ endDate: "2026-12-15", status: "active" }, "expired"],
    [{ endDate: "2027-01-30", status: "frozen" }, "frozen"],
    [null, "none"],
  ] as const)("%o is %s", (m, s) => expect(membershipStatus(m, t, 7)).toBe(s));
});

describe("roles and messages", () => {
  it("keeps discounts to owners and managers", () => {
    expect(can("manager", "payments.discount")).toBe(true);
    expect(can("front_desk", "payments.discount")).toBe(false);
    expect(can("trainer", "checkin")).toBe(true);
  });
  it("fills reminder templates and builds WhatsApp links with the 91 code", () => {
    expect(fillTemplate("Hi {name}, {plan} ends {date}", { name: "Asha", plan: "Monthly", gym: "G", date: "1 Jan" })).toBe("Hi Asha, Monthly ends 1 Jan");
    expect(whatsappLink("98765 43210", "hi")).toBe("https://wa.me/919876543210?text=hi");
  });
});
