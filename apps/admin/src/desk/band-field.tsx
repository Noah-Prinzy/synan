/**
 * Where a band number arrives. A USB or Bluetooth reader behaves as a keyboard: it types the
 * UID into the focused field and presses Enter, so Enter submits. A clerk without a reader
 * types the number printed inside the band. Spaces, colons and dashes are tolerated; the value
 * is shown in capitals, in mono, as it is printed.
 *
 * On Chrome for Android with NFC, "Tap band" reads the band with the phone itself (Web NFC); the
 * number it reads goes through the same path as a reader's. The button does not show elsewhere.
 *
 * After a refusal the text is selected, so the next scan replaces it instead of appending.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, type ReactNode } from "react";
import { Nfc, Smartphone } from "lucide-react";
import { Button, Field } from "@synan/ui/components";
import { normaliseBand } from "./copy";
import { DeskInput } from "./desk-input";
import { scanTargets, type ScanTarget } from "./scan";
import { useBandTap, type BandTapStatus } from "./use-band-tap";

export interface BandFieldHandle {
  focus: (select?: boolean) => void;
}

export const BandField = forwardRef<
  BandFieldHandle,
  {
    label: ReactNode;
    hint?: ReactNode;
    value: string;
    onChange: (value: string) => void;
    onSubmit: (value: string) => void;
    error?: string | null;
    disabled?: boolean;
    autoFocus?: boolean;
  }
>(function BandField({ label, hint, value, onChange, onSubmit, error, disabled, autoFocus }, ref) {
  const input = useRef<HTMLInputElement>(null);
  const submit = useRef(onSubmit);
  submit.current = onSubmit;
  const change = useRef(onChange);
  change.current = onChange;

  useImperativeHandle(ref, () => ({
    focus: (select = false) => {
      input.current?.focus();
      if (select) input.current?.select();
    },
  }));

  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);

  // A refusal selects the number, so the next scan replaces it.
  useEffect(() => {
    if (error && document.activeElement === input.current) input.current?.select();
  }, [error]);

  useEffect(() => {
    const target: ScanTarget = (uid) => {
      change.current(uid);
      input.current?.focus();
      submit.current(uid);
    };
    scanTargets.push(target);
    return () => {
      const index = scanTargets.indexOf(target);
      if (index >= 0) scanTargets.splice(index, 1);
    };
  }, []);

  // The phone's own reader: a band it reads arrives exactly as a USB reader's would.
  const tap = useBandTap((uid) => {
    const value = normaliseBand(uid);
    change.current(value);
    input.current?.focus();
    submit.current(value);
  });

  return (
    <>
      <Field label={label} hint={hint} error={error}>
        <DeskInput
          ref={input}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value.toUpperCase())}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              if (!disabled) onSubmit(event.currentTarget.value);
            }
          }}
          placeholder="Scan or type the band number"
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          lead={<Nfc size={16} strokeWidth={1.5} />}
          className="font-mono tracking-wide placeholder:font-sans placeholder:tracking-normal"
        />
      </Field>
      {tap.status !== "unsupported" ? (
        <span className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={disabled}
            onClick={() => (tap.listening ? tap.stop() : void tap.start())}
          >
            <Smartphone size={16} strokeWidth={1.5} aria-hidden="true" />
            {tap.listening ? "Stop reading" : "Tap band"}
          </Button>
          <span role="status" aria-live="polite" className="text-13 text-foreground">
            {TAP_COPY[tap.listening && tap.status !== "unreadable" ? "on" : tap.status]}
          </span>
        </span>
      ) : null}
    </>
  );
});

/** What the phone's own reader is doing, in one line beside its button. */
const TAP_COPY: Record<BandTapStatus, string | null> = {
  unsupported: null,
  off: null,
  starting: "Hold the band flat against the back of this phone.",
  on: "Hold the band flat against the back of this phone.",
  unreadable: "That band could not be read. Hold it still against the back of the phone, or type its number.",
  denied: "NFC is blocked for this page. Allow it in the browser's site settings, or type the number.",
  failed: "This phone's NFC did not start. Check NFC is on in the phone's settings, or type the number.",
};
