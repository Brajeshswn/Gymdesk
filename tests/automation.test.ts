import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, today } from "@/lib/dates";
import type { SCtx } from "@/lib/services/core";
import { createGym, listPlans } from "@/lib/services/gym";
import { createMember, renew } from "@/lib/services/members";
import { startTrial } from "@/lib/services/platform";
import { listMessages, markMessage, runGymAutomation, waNumber } from "@/lib/services/automation";

const T = today();
let C: SCtx, monthly: string, memberId: string;

async function org() { return (await db.select().from(schema.orgs).where(eq(schema.orgs.id, C.orgId)))[0]; }
const msgs = (kind: string) => db.select().from(schema.messages).where(and(eq(schema.messages.orgId, C.orgId), eq(schema.messages.kind, kind)));

beforeAll(async () => {
  const g = await createGym({ gymName: "Autopilot Gym", ownerName: "Owner C", email: "c@auto.dev", passwordHash: "x" });
  await startTrial(g.org.id);
  const o = (await db.select().from(schema.orgs).where(eq(schema.orgs.id, g.org.id)))[0];
  C = { orgId: o.id, userId: g.owner.id, role: "owner", org: o };
  monthly = (await listPlans(C)).find((p) => p.name === "Monthly")!.id;
  memberId = (await createMember(C, { name: "Ravi Kumar", phone: "98765 43210", planId: monthly, paidPaise: 0, mode: "cash" })).member.id;
});

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("WhatsApp autopilot", () => {
  it("queues one renewal reminder inside the reminder window and never repeats it", async () => {
    const day = addDays(T, 25); // the 30-day plan ends on T+29
    const r1 = await runGymAutomation(await org(), day);
    expect(r1.reminders).toBe(1);
    expect(r1.queued).toBe(1);
    const [m] = await msgs("renewal");
    expect(m.body).toContain("Hi Ravi");
    expect(m.status).toBe("queued");
    expect(m.params).toEqual(["Ravi", "Monthly", "Autopilot Gym", expect.any(String), expect.stringContaining("/m/")]);
    const r2 = await runGymAutomation(await org(), addDays(day, 1));
    expect(r2.reminders).toBe(0);
    expect(await msgs("renewal")).toHaveLength(1);
  });

  it("sends the owner's report only when there is a number for it", async () => {
    const day = addDays(T, 25);
    expect((await runGymAutomation(await org(), day)).report).toBe(false);
    await db.update(schema.orgs).set({ reportPhone: "9000012345" }).where(eq(schema.orgs.id, C.orgId));
    expect((await runGymAutomation(await org(), day)).report).toBe(true);
    const [rep] = await msgs("report");
    expect(rep.body).toContain("Active memberships: 1");
    expect(rep.body).toContain("Dues pending");
    expect((await runGymAutomation(await org(), day)).report).toBe(false); // once a day
  });

  it("nudges a member after the plan ends, and respects the switches", async () => {
    await db.update(schema.orgs).set({ expiryNotice: false }).where(eq(schema.orgs.id, C.orgId));
    expect((await runGymAutomation(await org(), addDays(T, 31))).expired).toBe(0);
    await db.update(schema.orgs).set({ expiryNotice: true }).where(eq(schema.orgs.id, C.orgId));
    expect((await runGymAutomation(await org(), addDays(T, 31))).expired).toBe(1);
    expect((await runGymAutomation(await org(), addDays(T, 40))).expired).toBe(0); // too long ago
  });

  it("drops waiting reminders once the member renews", async () => {
    expect((await listMessages(C, "queued")).filter((m) => m.memberId === memberId).length).toBeGreaterThan(0);
    await renew(C, memberId, { planId: monthly, paidPaise: 0, mode: "cash" });
    expect((await listMessages(C, "queued")).filter((m) => m.memberId === memberId)).toHaveLength(0);
  });

  it("sends through the WhatsApp Business API when it is configured", async () => {
    vi.stubEnv("WHATSAPP_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "123");
    vi.stubEnv("WHATSAPP_TEMPLATE_REPORT", "owner_report");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ messages: [{ id: "wamid.1" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await runGymAutomation(await org(), addDays(T, 26));
    expect(r.report).toBe(true);
    expect(r.sent).toBe(1);
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.to).toBe("919000012345");
    expect(body.template.name).toBe("owner_report");
    const rep = (await msgs("report")).find((m) => m.forDay === addDays(T, 26))!;
    expect(rep.status).toBe("sent");
    expect(rep.providerId).toBe("wamid.1");
  });

  it("records a refusal from WhatsApp as failed", async () => {
    vi.stubEnv("WHATSAPP_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "123");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "Template not approved" } }), { status: 400 })));
    const r = await runGymAutomation(await org(), addDays(T, 27));
    expect(r.failed).toBe(1);
    expect((await listMessages(C, "failed"))[0].error).toBe("Template not approved");
  });

  it("lets the desk mark a message sent, and keeps gyms apart", async () => {
    const [m] = await listMessages(C, "failed");
    await markMessage(C, m.id, "sent");
    expect((await listMessages(C, "sent")).some((x) => x.id === m.id)).toBe(true);
    const other = await createGym({ gymName: "Other", ownerName: "O", email: "o@auto.dev", passwordHash: "x" });
    const o = (await db.select().from(schema.orgs).where(eq(schema.orgs.id, other.org.id)))[0];
    await expect(markMessage({ orgId: o.id, userId: other.owner.id, role: "owner", org: o }, m.id, "skipped")).rejects.toThrow("not found");
    expect(waNumber("+91 98765-43210")).toBe("919876543210");
  });
});
