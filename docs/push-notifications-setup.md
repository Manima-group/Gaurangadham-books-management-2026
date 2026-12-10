# Phone pop-up notifications (Web Push) — setup

Every bell notification can also pop up on the person's phone, like WhatsApp, even when the app is closed.
It's free (no Firebase or paid service). Until the steps below are done, the app works exactly as before (bell only).

## 1. Run the SQL (once)
Neon SQL Editor → production branch → paste and run `docs/push-notifications-migration.sql`.
It only adds a new table `push_subscription` and is safe to run twice.

## 2. Create the keys (once)
On any computer with Node.js:

```
npx web-push generate-vapid-keys
```

It prints a **Public Key** and a **Private Key**. Keep the private key secret (don't paste it in chat or email).

## 3. Add them in Vercel
Vercel → project → Settings → Environment Variables (Production):

| Name | Value |
|---|---|
| `VAPID_PUBLIC_KEY` | the Public Key |
| `VAPID_PRIVATE_KEY` | the Private Key |
| `VAPID_SUBJECT` | `mailto:` + a contact email, e.g. `mailto:support@manima.co.in` (optional) |

Then **Redeploy** the latest production deployment so the keys are picked up.
Never change the keys later: every phone would have to turn pop-ups on again.

## 4. Each person turns it on (once per phone)
- Home page shows **“Get alerts on this phone” → Turn on notifications** (or Notifications page). The phone asks “Allow?” once.
- **Android (Chrome):** works in Chrome or from the installed app.
- **iPhone:** iOS 16.4 or newer, and only from the Home Screen app: Safari → Share → Add to Home Screen → open the app from the icon → Turn on. The card explains this on an iPhone.
- Notifications page has **Send a test** and **Turn off**.

## How it behaves
- Who gets a pop-up = exactly who gets the bell notification (same rules for every role). Tapping it opens the same page.
- Sent after the save finishes, so it never slows down or blocks any action. If a phone can't be reached, it is skipped; the bell still has it.
- Phones that removed the app or blocked pop-ups are forgotten automatically.
- Logging out stops pop-ups on that phone. Whoever logs in next turns them on for themselves (if the phone already allowed pop-ups, this happens automatically).
- Darshan Sevak (view-only) doesn't see the card.
