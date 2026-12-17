import { requireCtx } from "@/lib/auth";
import { inr } from "@/lib/money";
import { fmtDate, monthStart, today } from "@/lib/dates";
import { PAY_MODES, PAY_MODE_LABEL } from "@/lib/services/core";
import { EXPENSE_CATEGORIES, listExpenses, profitByMonth } from "@/lib/services/expenses";
import { addExpenseAction, deleteExpenseAction } from "@/app/actions";
import { Bars, Flash, Kpi, type SP } from "@/components/ui";

export const metadata = { title: "Expenses and profit" };

export default async function Expenses({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ctx = await requireCtx("expenses.manage");
  const t = today();
  const from = sp.from || monthStart(t), to = sp.to || t;
  const [list, pl] = await Promise.all([listExpenses(ctx, from, to), profitByMonth(ctx, 6)]);
  const cur = pl.months[pl.months.length - 1];
  const mx = Math.max(1, ...pl.months.flatMap((m) => [m.income, m.expenses]));
  return (
    <>
      <div className="top"><div><h1>Expenses and profit</h1><div className="sub">Rent, salaries, bills and the rest, against what you collect</div></div></div>
      <Flash sp={sp} />
      <div className="kpis">
        <Kpi label="Collected this month" value={inr(cur.income)} />
        <Kpi label="Spent this month" value={inr(cur.expenses)} tone="w" />
        <Kpi label="Profit this month" value={inr(cur.profit)} tone={cur.profit < 0 ? "x" : undefined} />
        <Kpi label="Profit, 6 months" value={inr(pl.months.reduce((s, m) => s + m.profit, 0))} />
      </div>
      <div className="grid2">
        <div className="panel">
          <h2>Collected and spent, last 6 months</h2>
          <div className="pl">{pl.months.map((m) => (
            <div key={m.key}>
              <div className="bars2"><i className="in" style={{ height: `${(m.income / mx) * 100}%` }} title={`Collected ${inr(m.income)}`} /><i className="out" style={{ height: `${(m.expenses / mx) * 100}%` }} title={`Spent ${inr(m.expenses)}`} /></div>
              <b className={m.profit < 0 ? "od" : ""}>{inr(m.profit)}</b><small>{m.label}</small>
            </div>
          ))}</div>
          <p className="note"><span className="key in" /> Collected <span className="key out" /> Spent. The number under each month is the profit.</p>
          <h3 style={{ margin: "16px 0 6px" }}>Where the money went, 90 days</h3>
          <Bars rows={pl.byCategory} fmt={(v) => inr(v)} />
        </div>
        <form action={addExpenseAction} className="panel">
          <h2>Record an expense</h2>
          <div className="fg">
            <label>Date<input type="date" name="day" defaultValue={t} max={t} required /></label>
            <label>Category<select name="category">{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label>Amount (₹)<input name="amount" type="number" min={1} step="1" required inputMode="numeric" /></label>
            <label>Paid by<select name="mode" defaultValue="cash">{PAY_MODES.map((x) => <option key={x} value={x}>{PAY_MODE_LABEL[x]}</option>)}</select></label>
          </div>
          <label style={{ marginTop: 12 }}>Note<input name="note" placeholder="December rent" /></label>
          <div className="act"><button className="btn p" type="submit">Save expense</button></div>
        </form>
      </div>
      <div className="panel" style={{ marginTop: 16 }}>
        <form className="bar" action="/expenses" style={{ marginBottom: 10 }}>
          <label>From<input type="date" name="from" defaultValue={from} /></label><label>To<input type="date" name="to" defaultValue={to} /></label>
          <button className="btn" type="submit">Show</button>
        </form>
        <h2>{list.length} expenses, {inr(list.reduce((s, e) => s + e.amountPaise, 0))}</h2>
        <div className="list">{list.length ? list.map((e) => (
          <div className="li" key={e.id}><div className="t"><b>{e.category} · {inr(e.amountPaise)}</b><small>{fmtDate(e.day)} · {PAY_MODE_LABEL[e.mode]}{e.note ? ` · ${e.note}` : ""}</small></div>
            <form action={deleteExpenseAction}><input type="hidden" name="id" value={e.id} /><button className="btn s" type="submit">Remove</button></form></div>
        )) : <div className="empty">No expenses in these dates.</div>}</div>
      </div>
    </>
  );
}
