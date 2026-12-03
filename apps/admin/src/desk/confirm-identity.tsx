/**
 * Confirm who they are (D-42, docs/06 D8), before a band is bound. A scanned pass or a found name
 * only names a registration: a screenshot or a forwarded pass would pull it up too. The person
 * holding the live phone can read the four-digit desk code on their pass (it changes every 30
 * seconds and works offline); the clerk types it here and the server checks it.
 *
 * No code (a flat phone, no pass on this phone): the clerk checks a photo ID against the name and
 * says so. Both ways are recorded with who and when. Five wrong codes lock code entry for this
 * pass for 15 minutes (the server decides); the photo-ID way still works.
 *
 * A confirmation lets this desk bind a band for this registration for 10 minutes.
 */
import { useEffect, useRef, useState } from "react";
import { IdCard, ShieldCheck } from "lucide-react";
import { Button, Dialog, Field } from "@synan/ui/components";
import type { DeskConfirmation, DeskRegistration } from "@synan/mock/command";
import { Notice } from "../kit";
import { displayName } from "./copy";
import { desk, deskErrorCode, deskFailure, fieldMessage } from "./desk-api";
import { DeskInput } from "./desk-input";
import { FlowFrame } from "./flow-parts";
import { track } from "./use-online";

/** Shown when code entry is locked for this pass. */
export const LOCKED_COPY =
  "Too many wrong codes for this pass, so code entry is locked (for 15 minutes; for the day after repeated wrong codes). Check their photo ID instead.";

export function ConfirmIdentityStep({
  row,
  autoFocus,
  disabled,
  onConfirmed,
  onCancel,
}: {
  row: DeskRegistration;
  autoFocus: boolean;
  /** Offline: the step stays, the action waits. */
  disabled: boolean;
  onConfirmed: (confirmation: DeskConfirmation) => void;
  /** Shown as the frame's close button (the lost-band flow); the bind step has none. */
  onCancel?: () => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState<"code" | "id" | null>(null);
  const [asking, setAsking] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const name = displayName(row);

  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);

  const send = async (body: { method: "code"; code: string } | { method: "id_checked" }) => {
    if (busy || disabled) return;
    setBusy(body.method === "code" ? "code" : "id");
    setError(null);
    setNotice(null);
    try {
      const confirmation = await track(desk.confirmIdentity(row.id, body));
      setAsking(false);
      onConfirmed(confirmation);
    } catch (failure) {
      setAsking(false);
      const field = fieldMessage(failure, "code");
      if (deskErrorCode(failure) === "RATE_LIMITED" && body.method === "code") {
        setLocked(true);
        setCode("");
      } else if (field) {
        setError(field);
        input.current?.focus();
        input.current?.select();
      } else {
        setNotice(deskFailure(failure, "They were not confirmed"));
      }
    } finally {
      setBusy(null);
    }
  };

  const submitCode = () => {
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 4) {
      setError("The desk code is four digits, on their pass under “Desk code”.");
      input.current?.focus();
      return;
    }
    void send({ method: "code", code: digits });
  };

  return (
    <FlowFrame
      id="desk-confirm"
      title="Confirm who they are"
      onCancel={onCancel}
      description={
        <>
          Before a band is bound or a lost one replaced. Their pass shows a four-digit desk code that changes every 30 seconds; it is on their phone now, even with no
          signal.
        </>
      }
    >
      {locked ? (
        <Notice tone="warning">{LOCKED_COPY}</Notice>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            submitCode();
          }}
        >
          <Field label="Ask for the code on their phone" hint="Four digits, under “Desk code” on their pass." error={error}>
            <DeskInput
              ref={input}
              value={code}
              disabled={disabled}
              onChange={(event) => {
                setCode(event.target.value.replace(/\D/g, "").slice(0, 4));
                if (error) setError(null);
              }}
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={4}
              autoComplete="one-time-code"
              enterKeyHint="done"
              placeholder="0000"
              lead={<ShieldCheck size={16} strokeWidth={1.5} />}
              className="max-w-48 font-mono text-21 tracking-[0.3em] tabular-nums placeholder:tracking-[0.3em]"
              data-testid="desk-confirm-code"
            />
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="primary" size="sm" loading={busy === "code"} disabled={disabled} className="w-full sm:w-auto">
              Confirm
            </Button>
            {disabled ? <span className="text-12 text-muted-foreground">Waiting for the connection.</span> : null}
          </div>
        </form>
      )}
      {notice ? <Notice tone="danger">{notice}</Notice> : null}
      <div>
        <Button type="button" variant="secondary" size="sm" disabled={disabled} onClick={() => setAsking(true)}>
          <IdCard size={16} strokeWidth={1.5} aria-hidden="true" />
          No code? I checked their photo ID
        </Button>
      </div>
      <Dialog
        open={asking}
        onClose={() => setAsking(false)}
        title="You checked their photo ID?"
        description={
          <>
            The name on it matches <span className="text-foreground">{name}</span>, and the photo is the person in front of you.
          </>
        }
        footer={
          <>
            <Button variant="secondary" size="compact" onClick={() => setAsking(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="compact" loading={busy === "id"} disabled={disabled} onClick={() => void send({ method: "id_checked" })}>
              Yes, I checked it
            </Button>
          </>
        }
      >
        <p className="text-13 leading-relaxed text-muted-foreground">
          Any ID with their name and photo: a national ID, passport, driving licence, or a student or work ID. Nothing about the ID is recorded,
          only that you checked one.
        </p>
      </Dialog>
    </FlowFrame>
  );
}
