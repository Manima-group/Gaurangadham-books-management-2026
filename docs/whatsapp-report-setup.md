# Daily WhatsApp sales report: setup

Sent with Meta's official WhatsApp Cloud API from the Manima AI-Tech Solutions business number.
That number can serve other apps too, so every message starts with "Report from {{1}}", where {{1}}
is the app name from the app's settings.

Cost: Meta utility rate for India (about ₹0.115–0.145 per message plus GST). 7 people × 30 days ≈ ₹30–40/month.

## 1. Database (Neon SQL Editor, production branch)
Run `docs/whatsapp-report-migration.sql`. It is additive only and safe to run twice.

## 2. Meta (one time)
1. A new SIM that is not registered on WhatsApp (it must receive the OTP).
2. business.facebook.com → create a Business portfolio: **Manima AI-Tech Solutions**.
3. developers.facebook.com → My Apps → Create app → "Connect with customers through WhatsApp", linked to that portfolio.
4. App → WhatsApp → API Setup → Add phone number. Display name **Manima AI-Tech Solutions**, category "IT services / Software". Verify the OTP and copy the **Phone number ID**.
5. Business settings → Billing & payments → add a card for the WhatsApp account (INR).
6. Business settings → Users → System users → Add (Admin) → Assign assets: the app + the WhatsApp account (full control)
   → Generate token: expiry **Never**, permissions `whatsapp_business_messaging`, `whatsapp_business_management`.
7. WhatsApp Manager → Message templates → Create, category **Utility**, language **English**, with the texts below.

### Template `dham_daily_sales` (Sector Sevak, 16 values)
```
📚 Report from {{1}}
🛕 Daily Sales: {{2}}
📅 {{3}}

📖 Books distributed: {{4}} (Big {{5}} · Small {{6}})
💵 Sales value: {{7}}
💰 Collected: {{8}} (Cash {{9}} · UPI {{10}})
🎪 Shared stall: {{11}}
🏦 Money submitted: {{12}}
👥 Devotees reported: {{13}}
⏳ Waiting for review: {{14}}
❗ Not reported: {{15}}
🏆 Top books: {{16}}

For more details, log in: https://books.manima.co.in/

Sent by Manima AI-Tech Solutions
```

### Template `all_dhams_daily_sales` (Chakra Sevak, 10 values)
```
📚 Report from {{1}}
🛕 All Dhams Daily Sales
📅 {{2}}

📖 Total books distributed: {{3}}
💵 Total sales value: {{4}}

🛕 Dham-wise
1. {{5}}
2. {{6}}
3. {{7}}
4. {{8}}
5. {{9}}
6. {{10}}

For more details, log in: https://books.manima.co.in/

Sent by Manima AI-Tech Solutions
```
Dham lines are ranked by books, e.g. "Hyderabad Dham: 86 books · ₹14,520". If a 7th Dham is added, line 6 shows the rest together ("Others (…)").
The login link is plain text in the body (WhatsApp makes it tappable); no URL button, so there is nothing extra for Meta to review.

The wording is fixed by Meta's approval; only the values change. Values are one line each (WhatsApp does not allow line breaks in values).

## 3. Vercel → Project → Settings → Environment Variables
| Name | Value |
|---|---|
| `WHATSAPP_TOKEN` | token from step 6 |
| `WHATSAPP_PHONE_NUMBER_ID` | from step 4 |
| `CRON_SECRET` | any long random text |
| `WHATSAPP_API_VERSION` | optional, default `v23.0` |
Redeploy after adding them.

## 4. Scheduler (free): cron-job.org
Vercel's free cron runs only once a day at a fixed time, so a time set in the app needs a trigger that runs more often.
Create a free cron-job.org job:
- URL: `https://<your-app-domain>/api/cron/whatsapp-report`
- Schedule: every 15 minutes
- Advanced → Headers: `Authorization: Bearer <CRON_SECRET>`

The endpoint sends **once per IST day**, at or after the time set in the app. Extra calls do nothing.
`vercel.json` also has a daily Vercel Cron at 04:00 UTC (Vercel free plan: runs some time between 9:30 and 10:30 AM IST). On its own it is enough for a send time of 09:30 or earlier; cron-job.org is only needed to send at an exact other time.

## 5. In the app (Chakra Sevak / Admin → Setup → WhatsApp Daily Report)
- **Add a person**: anyone in the people list with a phone number (Chakra Sevak, Sector Sevak or devotee).
  Choose their report: **One Dham** (`dham_daily_sales`, then pick the Dham) or **All Dhams** (`all_dhams_daily_sales`).
- In the list you can change a person's report or Dham, turn them ON/OFF, or remove them.
- People added before this choice existed keep working: Chakra Sevak → All Dhams, others → their own Dham.
- Tap **Send test now** for one person to check.
- Set the send time, which day the report covers, and turn daily sending ON.

Check without sending: `curl -H "Authorization: Bearer $CRON_SECRET" "https://<domain>/api/cron/whatsapp-report?dry=1&date=2026-12-09"`

Tests: `npx tsx --conditions=react-server tests/whatsapp-report.test.ts` (needs a DB with demo data and the migration).
