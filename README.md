# Gym Desk

Gym management software sold as a SaaS to single-location gyms in India. Each gym gets memberships, renewals, GST invoices, UPI-friendly payments, check-ins, classes, leads, reports and staff roles, and only ever sees its own data. You, the platform owner, run everything from a Super Admin area: gyms, trials, subscription plans, billing and support access.

## What's in it

## For gyms

| Area | What staff can do |
| --- | --- |
| Dashboard | Collections this month and the last 6 months, renewals due with a one-tap WhatsApp reminder, today's classes, lead follow-ups |
| Members | Search by name, ID or mobile; filter by active, ending soon, expired, frozen, has dues; profile with attendance strip, invoices, payments and plan history |
| Renewals and billing | Sell or renew a plan with an optional discount (owners and managers only), part-payment kept as dues, freeze and unfreeze (frozen days are added back) |
| GST | Tax invoices with SAC 999723, CGST and SGST split, IGST for members from another state, gapless numbering per financial year (`INV/26-27/00001`), printable or saved as PDF, GST register to copy into Excel |
| Payments | UPI, cash, card and bank transfer with reference numbers; collect dues against the oldest unpaid invoice first |
| Check-in | Type or scan a member ID or mobile number; expired and frozen members are turned away; dues and renewals are flagged; one visit a day is counted |
| Classes | Weekly schedule, bookings with capacity and automatic waitlist that moves up when someone cancels |
| Leads | Enquiry board from new to joined or lost, follow-up dates, convert into a member in one step |
| Reports | Renewal rate, collections by month, plan and payment mode, busiest hours and weekdays, new members, paid-up members who have stopped coming |
| Staff and roles | Owner, manager, front desk and trainer, each with set permissions; key actions are written to an audit log |
| Settings | Gym details and GSTIN, GST rate, prices with or without GST, reminder message, membership plans, password |

## Member app, UPI and QR check-in

- Every member has a private app link (`/m/<token>`), shared from their profile on WhatsApp. No password. It shows a membership card with QR, days left, dues, renewal plans, class booking for the week, their workout and diet plan, and progress charts. It can be added to the home screen.
- **UPI:** the member pays in any UPI app from a `upi://` link or QR (gym's UPI ID from Settings), then sends the UTR. The desk confirms it under Payments, which records the payment, or the renewal and its GST invoice. Invoices also carry a UPI QR for the balance. Razorpay auto-confirmation is the next step.
- **Door QR:** Settings, Door QR prints a poster. A member who has opened their app link once on their phone scans it to check themselves in. The desk can also scan the member's QR with the camera on the Check-in page.

## Switching from another app

Members, Import from Excel takes a CSV with Name and Mobile plus optional Plan, Start/End date, Dues, Member ID. It previews every row, flags problems, then imports. Current plans come across without new invoices; dues come across as an opening balance (not a GST invoice).

## Training and money

- Workout and diet templates (five starters per gym), assigned and edited per member; body measurements with history.
- Expenses by category, and a monthly profit view (collections minus expenses).
- SaaS plans: Free (25 members), Starter ₹699, Growth ₹1,499, Pro ₹2,999 a month. A gym whose trial ends can carry on Free if it fits.

## WhatsApp autopilot

Every morning around 9 AM IST (Vercel Cron calls `/api/cron/daily`), each active gym gets:

- a renewal reminder for every membership ending within its reminder window, once per membership;
- a nudge for members whose plan ended in the last 3 days and who haven't renewed;
- a morning report on the owner's WhatsApp: active memberships, ending soon, recently ended, dues, yesterday's collection and check-ins.

Reminders still waiting are dropped the moment a member renews. Owners switch each part on or off under Settings, and everything is listed on the WhatsApp autopilot page.

**Sending.** Without a WhatsApp Business API number, messages wait on that page and the desk sends each with one tap (it opens WhatsApp with the text typed). To send automatically, set these on the server:

| Variable | What |
|---|---|
| `WHATSAPP_TOKEN` | Permanent access token from Meta's WhatsApp Cloud API |
| `WHATSAPP_PHONE_NUMBER_ID` | The sending number's ID |
| `WHATSAPP_TEMPLATE_RENEWAL`, `WHATSAPP_TEMPLATE_EXPIRED` | Approved utility templates; body variables are name, plan, gym, date |
| `WHATSAPP_TEMPLATE_REPORT` | Approved template; variables are gym, date, active, ending soon, ended, dues, collected, check-ins |
| `WHATSAPP_TEMPLATE_LANG` | Template language code, default `en` |
| `CRON_SECRET` | Any long random string; Vercel Cron sends it so nobody else can trigger the run |

Meta only lets businesses start a chat with an approved template and charges per message.

## For you: Super Admin (`/admin`)

| Area | What you can do |
| --- | --- |
| Overview | Monthly recurring revenue, paying gyms, trials ending this week, gyms that need a payment, members and check-ins across all gyms, new gyms by month |
| Gyms | Search every gym; see its owner, plan, members against the plan limit, staff logins, check-ins and last activity |
| Onboard | Create a gym with its owner login and a free trial on any plan (gyms can also sign themselves up at `/signup`) |
| Subscriptions | Change a gym's plan and monthly or annual billing, extend a trial, record a payment (raises a GST invoice from you and moves paid-until forward), suspend or reactivate |
| Support access | Open a gym's app as its owner to help them. It shows a banner, lasts 2 hours and is written to the gym's admin activity log |
| Subscription plans | Prices, yearly price, member and staff limits, features, which plan new gyms trial on |
| Billing | Collections, invoices to gyms (printable), gyms that need a payment |
| Settings | Your company name, GSTIN and address for invoices, support contacts, trial length, days of grace after a missed payment, more Super Admins |

How access works: a new gym is on a free trial (14 days by default). After it pays, it stays open until its paid-until date plus the grace days. A gym whose trial ended, whose grace ran out, or that you suspended sees a "locked" screen instead of the app. Its data is kept. Adding members or staff beyond the plan's limit is refused with a message to upgrade.

Super Admins log in separately from gym staff, with their own sessions. Gym staff can't reach `/admin`.

## Tech

- Next.js 16 (App Router, server components and server actions), React 19, TypeScript
- Postgres with Drizzle ORM. Works with any Postgres, including Supabase
- Email and password login with server-side sessions (httpOnly cookie, hashed token in the database, bcrypt passwords)
- Money is stored in paise as integers; dates are in India time (`APP_TIMEZONE`, default `Asia/Kolkata`)
- Tests with Vitest against a real Postgres database

## Run it on your computer

You need Node.js 20 or newer and Postgres 15 or newer.

```bash
npm install
cp .env.example .env            # then edit DATABASE_URL if needed
createdb gymdesk                # or create the database another way
npm run db:migrate
npm run db:seed                 # optional: sample gyms, see below
npm run admin:create -- you@yourcompany.com "Your Name" "a-long-password"   # your Super Admin login
npm run dev                     # open http://localhost:3000
```

Sample logins after seeding: gym staff at `/login` with password `demo1234` (`owner@demo.gym`, `manager@demo.gym`, `desk@demo.gym`, `trainer@demo.gym`), and Super Admin at `/admin/login` with `admin@demo.gym` / `admin-demo-1234`. The seed adds 12 more gyms on different plans and states (trial, paying, payment due, trial ended, suspended).

Tests use a separate database:

```bash
createdb gymdesk_test
npm test
```

## Going live (not done yet, needs your go-ahead)

1. **Database: Supabase.** Create a project in the Mumbai (ap-south-1) region. Copy the pooled connection string (port 6543) into `DATABASE_URL`, then run `npm run db:migrate`. The second migration turns on row level security for every table, which shuts Supabase's public REST API out of the data; the app itself connects as the database owner.
2. **Hosting: Vercel.** Import the repository, set `DATABASE_URL` and `APP_TIMEZONE=Asia/Kolkata`, deploy. Point your domain at it.
3. Run `npm run admin:create` once to make your Super Admin login. Don't run `db:seed` on the live database.
4. In Super Admin settings, add your company GSTIN and support contacts.

## Next steps on the roadmap

- Online payments and auto-renew with Razorpay (UPI, cards, UPI AutoPay mandates), for members paying gyms and for gyms paying you
- Automatic WhatsApp and SMS reminders through the WhatsApp Business API (today it opens WhatsApp with the message filled in)
- Member app or portal: digital card with QR check-in, class booking, online renewal
- Biometric or RFID entry device integration
- Workout and diet plans, body measurements, PT session tracking
- Expenses and profit report, trainer commissions
- Data import from Excel for gyms moving from another system
