"use client";

import { changePasswordAction } from "@/app/actions/auth";
import { ActionForm, SubmitButton } from "@/components/client";
import { Field } from "@/components/ui";
import { PasswordInput, PasswordMatch } from "@/components/inputs";

export function PasswordForm() {
  return (
    <ActionForm action={changePasswordAction}>
      {(s) => (
        <>
          <Field label="Current password" htmlFor="current" error={s.fieldErrors?.current}><PasswordInput id="current" name="current" autoComplete="current-password" /></Field>
          <Field label="New password" htmlFor="next" error={s.fieldErrors?.next} help="At least 6 characters."><PasswordInput id="next" name="next" autoComplete="new-password" /></Field>
          <Field label="Type the new password again" htmlFor="confirm" error={s.fieldErrors?.confirm} clearOn={["next"]}><PasswordInput id="confirm" name="confirm" autoComplete="new-password" /><PasswordMatch a="next" b="confirm" /></Field>
          <SubmitButton>Change Password</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
