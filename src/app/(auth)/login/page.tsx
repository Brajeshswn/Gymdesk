import Link from "next/link";
import { loginAction } from "@/app/actions";
import { Flash, type SP } from "@/components/ui";

export const metadata = { title: "Log in" };

export default async function Login({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  return (
    <div className="auth">
      <div className="f">
        <div className="brand" style={{ color: "#0b0c0c" }}><i style={{ background: "#0b0c0c" }} />Gym Desk</div>
        <h1>Run your gym from one screen.</h1>
        <ul>
          <li>Memberships, renewals and dues</li>
          <li>GST invoices and UPI payments</li>
          <li>Check-ins, classes and leads</li>
          <li>Reports that show who is about to leave</li>
        </ul>
      </div>
      <form action={loginAction}>
        <h2>Log in</h2>
        <Flash sp={sp} />
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required autoComplete="current-password" /></label>
        <button className="btn p" type="submit">Log in</button>
        <p className="sub">New gym? <Link href="/signup">Create an account</Link></p>
      </form>
    </div>
  );
}
