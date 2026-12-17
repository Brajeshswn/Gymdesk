"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireCtx } from "@/lib/auth";
import { UserError } from "@/lib/services/core";
import { commitImport, previewImport, type ImportRow } from "@/lib/services/importer";

export type PreviewState =
  | null
  | { ok: false; error: string }
  | { ok: true; rows: ImportRow[]; good: number; bad: number; activeAfter: number; room: number | null; plan: string | null };

export async function previewImportAction(_prev: PreviewState, fd: FormData): Promise<PreviewState> {
  const ctx = await requireCtx("staff.manage");
  try {
    return { ok: true, ...(await previewImport(ctx, String(fd.get("csv") ?? ""))) };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    throw e;
  }
}

export async function commitImportAction(fd: FormData) {
  const ctx = await requireCtx("staff.manage");
  let msg: string;
  try {
    const r = await commitImport(ctx, String(fd.get("csv") ?? ""));
    msg = `Imported ${r.imported} member${r.imported === 1 ? "" : "s"}.` + (r.skipped ? ` ${r.skipped} row${r.skipped === 1 ? " was" : "s were"} left out.` : "");
  } catch (e) {
    if (e instanceof UserError) redirect("/members/import?error=" + encodeURIComponent(e.message));
    throw e;
  }
  revalidatePath("/", "layout");
  redirect("/members?ok=" + encodeURIComponent(msg));
}
