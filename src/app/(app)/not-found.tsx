import Link from "next/link";

export default function NotFound() {
  return <div className="panel"><h2>Not found</h2><p className="sub">This page doesn't exist or belongs to another gym.</p><Link className="btn" href="/dashboard">Go to the dashboard</Link></div>;
}
