"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { toPaise } from "@/lib/money";
import { UserError } from "@/lib/services/core";
import { portalBook, portalCancel, portalClaim } from "@/lib/services/portal";

const back = (token: string, k: "ok" | "error", msg: string, hash = "") => redirect(`/m/${token}?${k}=${encodeURIComponent(msg)}${hash}`);
const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

async function guard(token: string, hash: string, fn: () => Promise<string>) {
  let msg: string;
  try { msg = await fn(); } catch (e) {
    if (e instanceof UserError) back(token, "error", e.message, hash);
    throw e;
  }
  back(token, "ok", msg, hash);
}

export async function rememberMemberAction(token: string) {
  if (!/^[a-f0-9]{32}$/.test(token)) return;
  (await cookies()).set("gd_member", token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
}

export async function memberBookAction(fd: FormData) {
  const token = s(fd, "token");
  await guard(token, "#classes", async () => (await portalBook(token, s(fd, "classId"), s(fd, "day"))) === "waitlist" ? "The class is full, so you're on the waitlist." : "Booked. See you there!");
}

export async function memberCancelAction(fd: FormData) {
  const token = s(fd, "token");
  await guard(token, "#classes", async () => { await portalCancel(token, s(fd, "bookingId")); return "Booking cancelled."; });
}

export async function memberClaimAction(fd: FormData) {
  const token = s(fd, "token");
  await guard(token, "#pay", async () => {
    await portalClaim(token, { amountPaise: toPaise(s(fd, "amount") || 0), utr: s(fd, "utr"), planId: s(fd, "planId") || null });
    return "Thanks! The gym will confirm your payment shortly.";
  });
}
