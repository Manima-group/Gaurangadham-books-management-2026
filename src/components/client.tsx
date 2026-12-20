"use client";

import { createContext, startTransition, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { ActionState } from "@/lib/action";
import { toast } from "./toast";
import { PanelCancel, usePanel } from "./edit-panel";

const PendingCtx = createContext(false);

/**
 * Like useActionState, but submits via onSubmit so React does NOT clear the form
 * after a validation error — users never have to retype what they entered.
 */
export function useFormAction(action: (prev: ActionState, fd: FormData) => Promise<ActionState>) {
  const [state, setState] = useState<ActionState>({ status: "idle" } as ActionState);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const last = useRef(state);
  last.current = state;
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy.current) return; // ignore double taps
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
    const fd = new FormData(e.currentTarget, submitter);
    busy.current = true;
    setPending(true);
    // Run inside a transition so Next applies the refreshed page together with our result.
    startTransition(async () => {
      let res: ActionState;
      try {
        res = (await action(last.current, fd)) ?? ({ status: "idle" } as ActionState);
      } catch {
        res = {
          status: "error",
          message: "Something went wrong. Please try again.",
          detail: "If this keeps happening, check your internet connection.",
          at: Date.now(),
        } as ActionState;
      }
      startTransition(() => {
        setState(res);
        busy.current = false;
        setPending(false);
      });
    });
  };
  return { state, onSubmit, pending };
}

export function PendingProvider({ pending, children }: { pending: boolean; children: ReactNode }) {
  return <PendingCtx.Provider value={pending}>{children}</PendingCtx.Provider>;
}

export function SubmitButton({
  children,
  pending,
  variant = "primary",
  className = "",
  name,
  value,
  size,
  noCancel,
}: {
  children: ReactNode;
  pending?: string;
  /** Don't add the panel's Cancel next to this button (e.g. a second form in the same panel). */
  noCancel?: boolean;
  variant?: "primary" | "secondary" | "danger" | "success" | "warn";
  className?: string;
  name?: string;
  value?: string;
  size?: "sm";
}) {
  const ctx = useContext(PendingCtx);
  const { pending: fsPending } = useFormStatus();
  const isPending = ctx || fsPending;
  // Only the button that was tapped shows the spinner; any other button in the same form just waits, dimmed.
  // (Pressing Enter also "clicks" the form's first button, so that one spins then.)
  const [tapped, setTapped] = useState(false);
  useEffect(() => { if (!isPending) setTapped(false); }, [isPending]);
  const spinning = isPending && (tapped || !name); // a lone unnamed button may be submitted without a tap
  const panel = usePanel();
  const button = (
    <button
        type="submit"
        name={name}
        value={value}
        disabled={isPending}
        aria-busy={spinning || undefined}
        onClick={() => setTapped(true)}
        className={`btn-${variant} ${size === "sm" ? "btn-sm" : ""} ${spinning ? "disabled:opacity-100 disabled:cursor-wait" : ""} ${className}`}
      >
        {spinning ? (
          <>
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />
            {pending ?? "Please wait…"}
          </>
        ) : (
          children
        )}
      </button>
  );
  // Inside an edit panel, Cancel sits right next to Save.
  if (!panel || noCancel) return button;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {button}
      <PanelCancel size={size} />
    </span>
  );
}

/**
 * A plain submit button for a one-tap form (`<form action={serverAction}>`) that keeps its own look
 * (link, chip, menu row…) but, while the save runs, shows a spinner + `pending` text and can't be tapped twice.
 */
export function PendingButton({ children, pending, className = "", disabled, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { pending?: string }) {
  const { pending: busy } = useFormStatus();
  return (
    <button
      type="submit"
      {...rest}
      disabled={busy || disabled}
      aria-busy={busy || undefined}
      className={`${className} ${busy ? "inline-flex cursor-wait items-center gap-2 opacity-80" : ""}`}
    >
      {busy ? (
        <>
          <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />
          {pending ?? "Please wait…"}
        </>
      ) : (
        children
      )}
    </button>
  );
}

/**
 * Shows the result of a form as a toast (one fixed spot, auto-dismiss), so the page never jumps
 * or pushes rows around. Field-level errors still show under their fields.
 */
export function ActionMessage({ state }: { state: ActionState }) {
  useEffect(() => {
    if (state.status === "idle" || !state.message) return;
    toast({ tone: state.status === "success" ? "success" : "error", title: state.message, detail: state.detail, next: state.next });
  }, [state.at, state.status, state.message, state.detail, state.next]);
  return null;
}

/**
 * A form bound to a server action. Its confirmation/error message appears as a toast.
 * `children` can be a function receiving the current state (for field errors).
 */
export function ActionForm({
  action,
  children,
  className = "space-y-4",
  resetOnSuccess = true,
  hideOnSuccess,
}: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  children: ReactNode | ((s: ActionState) => ReactNode);
  className?: string;
  resetOnSuccess?: boolean;
  hideOnSuccess?: boolean;
}) {
  const { state, onSubmit, pending } = useFormAction(action);
  const formRef = useRef<HTMLFormElement>(null);
  const panel = usePanel();
  useEffect(() => {
    if (state.status !== "success") return;
    if (resetOnSuccess) formRef.current?.reset();
    panel?.saved(); // a saved edit panel closes by itself
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.at, state.status, resetOnSuccess]);
  return (
    <>
      <ActionMessage state={state} />
      {!(hideOnSuccess && state.status === "success") && (
        <PendingProvider pending={pending}>
          <form ref={formRef} onSubmit={onSubmit} className={className} noValidate>
            {typeof children === "function" ? children(state) : children}
          </form>
        </PendingProvider>
      )}
    </>
  );
}

