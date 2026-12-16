import { adminLoginAction } from "../actions";
import { Flash, type SP } from "@/components/ui";

export const metadata = { title: "Super Admin" };

export default async function AdminLogin({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  return (
    <main style={{ maxWidth: 440, margin: "12vh auto" }}>
      <form action={adminLoginAction} className="panel" style={{ display: "grid", gap: 14 }}>
        <h1>Gym Desk Admin</h1>
        <p className="sub" style={{ margin: 0 }}>For the Gym Desk team only. Gym staff log in at <a href="/login">/login</a>.</p>
        <Flash sp={sp} />
        <label>Email<input name="email" type="email" required autoComplete="username" /></label>
        <label>Password<input name="password" type="password" required autoComplete="current-password" /></label>
        <button className="btn p" type="submit">Log in</button>
      </form>
    </main>
  );
}
