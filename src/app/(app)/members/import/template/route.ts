import { requireCtx } from "@/lib/auth";
import { listPlans } from "@/lib/services/gym";

export async function GET() {
  const ctx = await requireCtx("staff.manage");
  const [a, b] = await listPlans(ctx, true);
  const body = [
    "Name,Mobile,Email,Gender,Plan,Start date,End date,Dues,Member ID,Notes",
    `Rahul Sharma,98765 43210,rahul@example.com,Male,${a?.name ?? "Monthly"},01-12-2026,,500,,Morning batch`,
    `Priya Nair,91234 56789,,Female,${b?.name ?? a?.name ?? "Monthly"},15-11-2026,,,,`,
    "Amit Verma,99887 76655,,,,,,,,Enquiry only, no plan yet",
  ].join("\r\n");
  return new Response("\uFEFF" + body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="members-import-sample.csv"' } });
}
