import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { fmtDate } from "@/lib/dates";
import { classDay } from "@/lib/services/classes";
import { listMembers } from "@/lib/services/members";
import { archiveClassAction, bookAction, cancelBookingAction } from "@/app/actions";
import { ConfirmButton } from "@/components/client";
import { Flash, type SP } from "@/components/ui";

export const metadata = { title: "Class" };

export default async function ClassDay({ params, searchParams }: { params: Promise<{ id: string; day: string }>; searchParams: SP }) {
  const [{ id, day }, sp] = await Promise.all([params, searchParams]);
  const ctx = await requireCtx();
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) notFound();
  const d = await classDay(ctx, id, day);
  if (!d) notFound();
  const { cls, list } = d;
  const booked = new Set(list.map((b) => b.member_id));
  const eligible = (await listMembers(ctx, { branchId: cls.branchId })).filter((m) => (m.status === "active" || m.status === "expiring") && !booked.has(m.id));
  const n = list.filter((b) => b.status !== "waitlist").length;
  return (
    <>
      <div className="top"><div><h1>{cls.name}</h1><div className="sub">{fmtDate(day)} · {cls.startTime.slice(0, 5)} · {cls.durationMin} min · {n}/{cls.capacity} booked</div></div>
        <Link className="btn" href="/classes">All classes</Link></div>
      <Flash sp={sp} />
      <div className="grid2">
        {can(ctx.role, "classes.book") && (
          <form action={bookAction} className="panel">
            <h2>Book a member</h2>
            <input type="hidden" name="classId" value={cls.id} /><input type="hidden" name="day" value={day} />
            <label>Member<select name="memberId" required>{eligible.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.code})</option>)}</select></label>
            <div className="act"><button className="btn p" type="submit">{n >= cls.capacity ? "Add to waitlist" : "Book"}</button></div>
          </form>
        )}
        <div className="panel"><h2>Booked</h2><div className="list">
          {list.length ? list.map((b) => (
            <form className="li" key={b.id} action={cancelBookingAction}>
              <div className="t"><Link href={`/members/${b.member_id}`}><b>{b.name}</b></Link><small>{b.code}</small></div>
              <span className={"chip " + b.status}>{b.status === "waitlist" ? "Waitlist" : b.status === "attended" ? "Attended" : "Booked"}</span>
              <input type="hidden" name="bookingId" value={b.id} /><input type="hidden" name="classId" value={cls.id} /><input type="hidden" name="day" value={day} />
              {can(ctx.role, "classes.book") && <button className="btn s d" type="submit">Cancel</button>}
            </form>
          )) : <div className="empty">No bookings yet.</div>}
        </div></div>
      </div>
      {can(ctx.role, "classes.manage") && (
        <form action={archiveClassAction} className="act"><input type="hidden" name="classId" value={cls.id} />
          <ConfirmButton className="btn d" message="Remove this class from the schedule on every day?">Remove class from schedule</ConfirmButton></form>
      )}
    </>
  );
}
