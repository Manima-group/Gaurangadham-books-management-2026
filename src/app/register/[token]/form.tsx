"use client";

import { registerDevotee } from "@/app/actions/registration";
import { ActionForm, SubmitButton } from "@/components/client";
import { Field } from "@/components/ui";
import { MobileInput, PasswordInput, PasswordMatch } from "@/components/inputs";

export function RegisterForm({ token, needsApproval }: { token: string; needsApproval: boolean }) {
  return (
    <ActionForm action={registerDevotee} resetOnSuccess={false}>
      {(s) => (
        <>
          <input type="hidden" name="token" value={token} />
          <Field label="Full name" htmlFor="name" error={s.fieldErrors?.name}>
            <input id="name" name="name" autoComplete="name" className="field-input" />
          </Field>
          <Field label="Mobile number" htmlFor="phone" error={s.fieldErrors?.phone} help="You will log in with this number.">
            <MobileInput id="phone" name="phone" placeholder="98765 43210" />
          </Field>
          <Field label="Choose a password" htmlFor="password" error={s.fieldErrors?.password} help="At least 6 characters.">
            <PasswordInput id="password" name="password" autoComplete="new-password" />
          </Field>
          <Field label="Type the password again" htmlFor="confirm" error={s.fieldErrors?.confirm} clearOn={["password"]}>
            <PasswordInput id="confirm" name="confirm" autoComplete="new-password" />
            <PasswordMatch a="password" b="confirm" />
          </Field>
          <label className="flex items-start gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3 text-sm text-ink-700">
            <input type="checkbox" name="consent" className="mt-0.5 h-5 w-5 accent-brand-600" />
            <span>I agree that my name and mobile number are kept in this app for book distribution seva and shared only with my Sector Sevak and Chakra Sevaks.</span>
          </label>
          {s.fieldErrors?.consent && <p className="text-sm font-medium text-red-700">{s.fieldErrors.consent}</p>}
          <SubmitButton className="w-full min-h-14 text-lg" pending="Registering…">Register</SubmitButton>
          <p className="text-center text-xs text-ink-500" data-testid="register-after">
            {needsApproval
              ? "After registering you can log in at once. Your Sector Sevak approves you and turns on what you need."
              : "After registering you can start at once — contacts and book distribution. You can sell once your Sector Sevak gives you books."}
          </p>
        </>
      )}
    </ActionForm>
  );
}
