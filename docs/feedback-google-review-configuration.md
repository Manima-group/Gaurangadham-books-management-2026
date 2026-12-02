# Feedback → optional "Review us on Google" link

After a user submits **internal** app feedback, the Thank-you screen can show an optional
**Review us on Google** button that opens Manima AI-Tech Solutions' official Google review page.

## Rules the code follows
- The same button is shown for **every** rating (1–5), any tags, any comment, anonymous or not. No review gating.
- Nothing is sent, copied or prefilled to Google. The internal feedback stays only in the app (`app_feedback`).
- No incentives, no "5 stars" wording. The user may simply tap **Done**.
- If `GOOGLE_REVIEW_URL` is missing or invalid the button is hidden; feedback works as before.
- A click is not recorded as a completed review.

## Valid link
`https` only, on a Google host (`g.page`, `google.com`, `search.google.com`, `maps.google.com`, `maps.app.goo.gl`).
`g.page` links must look like `https://g.page/r/<id>/review`. Checked in `src/lib/google-review.ts`.

Official link (from the business owner, Business Profile → Read reviews → Get more reviews):
`https://g.page/r/CQ6S7dd3B92FECE/review`

## Set it on Vercel (owner does this)
1. Vercel → project **gaurangadham-books-management-2026** → Settings → Environment Variables.
2. Add `GOOGLE_REVIEW_URL` = `https://g.page/r/CQ6S7dd3B92FECE/review`, environment **Production** (and Preview if wanted).
3. Same for the demo project **gaurangadham-books-demo** if the demo should show it.
4. Redeploy (Deployments → latest → Redeploy). Do **not** change `BETTER_AUTH_SECRET` or other variables.

## Check
Turn ON Setup → App Feedback, log in as a test user (2nd login or tap Log out), submit feedback with any rating →
the Thank-you screen shows **Review us on Google**; tapping it opens Google in a new tab.

## Tests
- `npx tsx tests/google-review.test.ts` — link validation and missing config.
- `python3 e2e/google_review.py` (local server on :3100) — button shown for ratings 1–5, link target, hidden without config.
