import Link from "next/link";
import { signupAction } from "@/app/actions";
import { Flash, type SP } from "@/components/ui";

export const metadata = { title: "Create your gym" };

export default async function Signup({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  return (
    <div className="auth">
      <div className="f">
        <div className="brand" style={{ color: "#0b0c0c" }}><i style={{ background: "#0b0c0c" }} />Gym Desk</div>
        <h1>Set up your gym in two minutes.</h1>
        <ul>
          <li>Starter plans are added for you; change prices any time</li>
          <li>Add your GSTIN for tax invoices</li>
          <li>Invite your manager, front desk and trainers</li>
        </ul>
      </div>
      <form action={signupAction}>
        <h2>Create your gym</h2>
        <Flash sp={sp} />
        <label>Gym name<input name="gymName" required /></label>
        <label>Your name<input name="ownerName" required autoComplete="name" /></label>
        <label>Mobile<input name="phone" inputMode="tel" autoComplete="tel" /></label>
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" minLength={8} required autoComplete="new-password" /></label>
        <button className="btn p" type="submit">Create gym</button>
        <p className="sub">Already have an account? <Link href="/login">Log in</Link></p>
      </form>
    </div>
  );
}
