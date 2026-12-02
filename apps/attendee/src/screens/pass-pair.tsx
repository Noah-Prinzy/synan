import { pageTitle } from "@synan/ui/brand";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useSession } from "../data/auth";
import { bindBand, bindTappedBand, boundBand, devCodeHint, type BindResult } from "../data/pair";
import { usePass } from "../data/pass";
import { useDataVersion } from "../data/live";
import { PANEL, PageShell } from "../components/page";
import { buttonClass, MorphSkeleton, RewardMoment } from "@synan/ui/components";
import { fieldClass } from "../components/form-styles";

type NdefReader = {
  scan: (options?: { signal?: AbortSignal }) => Promise<void>;
  addEventListener: (
    type: "reading",
    listener: (event: { serialNumber: string }) => void,
    options?: { once?: boolean; signal?: AbortSignal },
  ) => void;
};

const nfcSupported = typeof window !== "undefined" && "NDEFReader" in window;

/**
 * A5 · Bind wristband, in the approved layout (2026-12-02): two ways, two panels, nothing else.
 * Tap the band to the phone (Web NFC, Android Chrome), or type the desk code. Using the desk code
 * stops a tap reading in progress, so a stray band read never binds behind it.
 */
export default function PassPair() {
  useEffect(() => {
    document.title = pageTitle("Bind wristband");
  }, []);

  useSession();
  useDataVersion();
  const passResource = usePass();
  const bound = passResource.status === "ready" ? passResource.data.band : boundBand();
  const [code, setCode] = useState("");
  const [state, setState] = useState<"idle" | "loading" | "listening" | "success" | "error" | "denied">("idle");
  const [result, setResult] = useState<BindResult | null>(null);
  const [emptyError, setEmptyError] = useState(false);
  /** Tap reading could not start for a reason other than permission: the desk code is the way. */
  const [tapFailed, setTapFailed] = useState(false);

  const mountedRef = useRef(true);
  const scanAbortRef = useRef<AbortController | null>(null);

  const stopTap = useCallback(() => {
    scanAbortRef.current?.abort();
    scanAbortRef.current = null;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopTap();
    };
  }, [stopTap]);

  function finish(outcome: BindResult) {
    if (!mountedRef.current) return;
    setResult(outcome);
    setState(outcome.ok ? "success" : "error");
  }

  function switchToDeskCode() {
    if (!scanAbortRef.current) return;
    stopTap();
    setState("idle");
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (state === "loading") return;
    stopTap();
    if (code.trim().length !== 6) {
      setEmptyError(true);
      document.getElementById("code")?.focus();
      return;
    }
    setState("loading");
    await new Promise((resolve) => setTimeout(resolve, 400));
    finish(await bindBand(code));
  }

  async function startTap() {
    stopTap();
    setResult(null);
    setTapFailed(false);
    const controller = new AbortController();
    scanAbortRef.current = controller;
    try {
      const Reader = (window as unknown as { NDEFReader: new () => NdefReader }).NDEFReader;
      const reader = new Reader();
      setState("listening");
      await reader.scan({ signal: controller.signal });
      if (controller.signal.aborted || !mountedRef.current) return;
      reader.addEventListener(
        "reading",
        ({ serialNumber }) => {
          stopTap();
          const uid = serialNumber.replace(/:/g, "").toUpperCase();
          void Promise.resolve(bindTappedBand(uid)).then(finish);
        },
        { once: true, signal: controller.signal },
      );
    } catch (error) {
      if (controller.signal.aborted || !mountedRef.current) return;
      stopTap();
      // NotAllowedError: the person (or Chrome's settings) refused NFC permission.
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        setState("denied");
        return;
      }
      setState("idle");
      setTapFailed(true);
    }
  }

  function stopReading() {
    stopTap();
    setState("idle");
  }

  const success = state === "success" && result?.ok ? result : null;

  const header = (
    <>
      <h1 className="font-display text-40 leading-[1.05] font-medium tracking-tight">{success ? "Band bound." : "Bind your wristband"}</h1>
      <p className="mt-3 max-w-[52ch] text-17 text-muted-foreground">
        {success
          ? "This band is now you. Tap it at every door inside the venue."
          : "Then the gate opens with a tap of your wrist. Your pass on the phone keeps working too."}
      </p>
    </>
  );

  if (success) {
    return (
      <PageShell>
        <div className="enter max-w-190 pt-6 md:pt-10">
          {header}
          <p className="mt-4 text-15 font-medium">
            <RewardMoment>Bound to your pass</RewardMoment>
          </p>
          <section className={`${PANEL} mt-7 p-5 sm:p-6`} aria-label="The bound band">
            <p className="text-13 font-medium text-muted-foreground">Band UID</p>
            <p className="mt-2 font-mono text-17 tracking-wider uppercase">{success.band.uid}</p>
          </section>
          <Link to="/pass" className={buttonClass("primary", "md", "mt-6")}>
            View my pass
          </Link>
        </div>
      </PageShell>
    );
  }

  const failure = state === "error" && result && !result.ok ? result : null;

  return (
    <PageShell>
      <div className="enter max-w-190 pt-6 md:pt-10">
        {header}

        {passResource.status === "loading" ? (
          <div aria-busy="true" aria-label="Checking your pass" className={`${PANEL} mt-7 space-y-4 p-5 sm:p-6`}>
            <MorphSkeleton width="50%" height="1.5rem" />
            <MorphSkeleton width="100%" height="3rem" />
            <MorphSkeleton width="80%" />
          </div>
        ) : bound ? (
          <section className={`${PANEL} mt-7 p-5 sm:p-6`} aria-labelledby="bound-title">
            <h2 id="bound-title" className="text-21 font-medium">
              Already bound
            </h2>
            <p className="mt-1 text-15 text-muted-foreground">
              Band <span className="font-mono">{bound.hint}</span> is bound to your pass. If it is lost, report it in Account first.
            </p>
            <Link to="/pass" className={buttonClass("secondary", "md", "mt-4")}>
              Back to my pass
            </Link>
          </section>
        ) : (
          <div className="mt-7 grid gap-4">
            <section className={`${PANEL} p-5 sm:p-6`} aria-labelledby="tap-title">
              <h2 id="tap-title" className="text-21 font-medium">
                Tap it on your phone
              </h2>
              {nfcSupported ? (
                <>
                  <p className="mt-1 text-15 text-muted-foreground" aria-live="polite">
                    {state === "listening" ? "Reading… hold the wristband to the back of the phone." : "Hold the wristband to the back of the phone."}
                  </p>
                  {state === "denied" ? (
                    <div role="alert" className="mt-4">
                      <p className="text-15 font-medium text-warning">
                        <span aria-hidden="true" className="mr-2 font-mono">!</span>
                        NFC permission was refused
                      </p>
                      <p className="mt-1 text-15 text-muted-foreground">
                        Allow NFC for this site in Chrome's site settings and try again, or use the desk code below.
                      </p>
                    </div>
                  ) : tapFailed ? (
                    <p role="alert" className="mt-4 text-15 text-muted-foreground">
                      This phone couldn't start reading. Use the desk code below.
                    </p>
                  ) : null}
                  {state === "listening" ? (
                    <button type="button" onClick={stopReading} className={buttonClass("secondary", "md", "mt-4")}>
                      Stop reading
                    </button>
                  ) : (
                    <button type="button" onClick={startTap} className={buttonClass("primary", "md", "mt-4")}>
                      Start tapping
                    </button>
                  )}
                </>
              ) : (
                <p className="mt-1 text-15 text-muted-foreground">
                  This phone or browser can't read wristbands (it needs Chrome on an Android phone with NFC). Use the desk code below.
                </p>
              )}
            </section>

            <section className={`${PANEL} p-5 sm:p-6`} aria-labelledby="code-title">
              <h2 id="code-title" className="text-21 font-medium">
                Or type the desk code
              </h2>
              <p className="mt-1 text-15 text-muted-foreground">The help desk gives you a 6-character code with your band.</p>
              {import.meta.env.DEV && devCodeHint ? (
                <p className="mt-1 text-13 text-muted-foreground">
                  Mock build: try <span className="font-mono">{devCodeHint}</span>
                </p>
              ) : null}

              <form noValidate onSubmit={handleSubmit} className="mt-5">
                <label htmlFor="code" className="text-15 font-medium">
                  Desk code
                </label>
                <input
                  id="code"
                  type="text"
                  inputMode="text"
                  autoComplete="one-time-code"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="go"
                  value={code}
                  onFocus={switchToDeskCode}
                  onChange={(event) => {
                    switchToDeskCode();
                    setCode(event.target.value.toUpperCase());
                    setEmptyError(false);
                  }}
                  maxLength={6}
                  aria-invalid={failure || emptyError ? true : undefined}
                  aria-describedby={failure || emptyError ? "code-error" : undefined}
                  className={`mt-2 ${fieldClass} max-w-80 font-mono tracking-[0.3em] uppercase placeholder:font-sans placeholder:tracking-normal placeholder:normal-case`}
                  placeholder="6 letters and numbers"
                  disabled={state === "loading"}
                />

                {emptyError ? (
                  <p id="code-error" role="alert" className="mt-3 text-15 text-destructive">
                    <span aria-hidden="true" className="mr-1.5 font-mono">✕</span>
                    Enter all 6 characters of the code from the desk.
                  </p>
                ) : failure ? (
                  <div id="code-error" role="alert" className="mt-3">
                    {failure.reason === "already_bound" ? (
                      <p className="text-15 text-destructive">
                        Already bound to another attendee.{" "}
                        <Link to="/account" className="underline underline-offset-4">
                          Get help
                        </Link>
                      </p>
                    ) : failure.reason === "failed" ? (
                      <p className="text-15 text-destructive">{failure.message}</p>
                    ) : (
                      <p className="text-15 text-destructive">Unknown band. Check the code and try again.</p>
                    )}
                  </div>
                ) : null}

                <button type="submit" className={buttonClass("secondary", "md", "mt-4")} aria-busy={state === "loading" || undefined}>
                  {state === "loading" ? "Checking…" : "Bind"}
                </button>
              </form>
            </section>
          </div>
        )}
      </div>
    </PageShell>
  );
}
