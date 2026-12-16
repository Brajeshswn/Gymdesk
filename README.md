# Gym Desk

Gym and fitness-centre management software for Indian gyms: memberships, renewals, GST invoices, UPI-friendly payments, check-ins, classes, leads, reports, staff roles and multiple branches. Many gyms can use one installation; each gym only ever sees its own data.

## What's in it

| Area | What staff can do |
| --- | --- |
| Dashboard | Collections this month and the last 6 months, renewals due with a one-tap WhatsApp reminder, today's classes, lead follow-ups |
| Members | Search by name, ID or mobile; filter by active, ending soon, expired, frozen, has dues; profile with attendance strip, invoices, payments and plan history |
| Renewals and billing | Sell or renew a plan with an optional discount (owners and managers only), part-payment kept as dues, freeze and unfreeze (frozen days are added back) |
| GST | Tax invoices with SAC 999723, CGST and SGST split, IGST for members from another state, gapless numbering per financial year (`INV/26-27/00001`), printable or saved as PDF, GST register to copy into Excel |
| Payments | UPI, cash, card and bank transfer with reference numbers; collect dues against the oldest unpaid invoice first |
| Check-in | Type or scan a member ID or mobile number; expired and frozen members are turned away; dues and renewals are flagged; one visit a day is counted |
| Classes | Weekly schedule per branch, bookings with capacity and automatic waitlist that moves up when someone cancels |
| Leads | Enquiry board from new to joined or lost, follow-up dates, convert into a member in one step |
| Reports | Renewal rate, collections by month, plan and payment mode, busiest hours and weekdays, new members, paid-up members who have stopped coming |
| Staff and roles | Owner, manager, front desk and trainer, each with set permissions; front desk and trainers are limited to their branch; key actions are written to an audit log |
| Settings | Gym details and GSTIN, GST rate, prices with or without GST, reminder message, plans, branches, password |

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
npm run db:seed                 # optional: sample gym with 150 members
npm run dev                     # open http://localhost:3000
```

Sample logins after seeding (password `demo1234` for all): `owner@demo.gym`, `manager@demo.gym`, `desk@demo.gym`, `trainer@demo.gym`. Or go to `/signup` to create a fresh gym.

Tests use a separate database:

```bash
createdb gymdesk_test
npm test
```

## Going live (not done yet, needs your go-ahead)

1. **Database: Supabase.** Create a project in the Mumbai (ap-south-1) region. Copy the pooled connection string (port 6543) into `DATABASE_URL`, then run `npm run db:migrate`. The second migration turns on row level security for every table, which shuts Supabase's public REST API out of the data; the app itself connects as the database owner.
2. **Hosting: Vercel.** Import the repository, set `DATABASE_URL` and `APP_TIMEZONE=Asia/Kolkata`, deploy. Point your domain at it.
3. Don't run `db:seed` on the live database.

## Next steps on the roadmap

- Online payments and auto-renew with Razorpay (UPI, cards, UPI AutoPay mandates)
- Automatic WhatsApp and SMS reminders through the WhatsApp Business API (today it opens WhatsApp with the message filled in)
- Member app or portal: digital card with QR check-in, class booking, online renewal
- Biometric or RFID entry device integration
- Workout and diet plans, body measurements, PT session tracking
- Expenses and profit report, trainer commissions
- Data import from Excel for gyms moving from another system
