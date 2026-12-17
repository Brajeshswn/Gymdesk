import { requireCtx } from "@/lib/auth";
import { qrSvg } from "@/lib/services/portal";
import { baseUrl } from "@/lib/url";
import { newDoorCodeAction } from "@/app/actions";
import { PrintButton } from "@/components/client";
import { Flash, type SP } from "@/components/ui";

export const metadata = { title: "Door QR for check-in" };

export default async function DoorQr({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ctx = await requireCtx("staff.manage");
  const url = `${await baseUrl()}/door/${ctx.org.doorToken}`;
  const svg = await qrSvg(url, 420);
  return (
    <>
      <div className="top noprint"><div><h1>Door QR for check-in</h1><div className="sub">Print this and stick it at the entrance. Members scan it with their phone camera to check themselves in.</div></div>
        <div className="r"><PrintButton /><form action={newDoorCodeAction}><button className="btn" type="submit">Make a new QR</button></form></div></div>
      <Flash sp={sp} />
      <div className="poster">
        <h2>{ctx.org.name}</h2>
        <p>Scan to check in</p>
        <div className="posterqr" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="sub">Open your membership link once on your phone, then just scan this every visit.</p>
      </div>
      <p className="note noprint">Making a new QR stops the old one working, for example if a photo of it was shared outside the gym.</p>
    </>
  );
}
