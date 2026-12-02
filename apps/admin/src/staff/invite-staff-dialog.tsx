/**
 * Invite a staff member (`POST /api/v1/staff`, admin only, audited).
 *
 * The server creates the account without a password and emails a one-time 72-hour activation link
 * pointing to the role's app: Gate Scanner for security staff, Admin Command for other roles.
 * Re-inviting an address whose invitation is still pending sends a fresh link.
 */
import { useEffect, useRef, useState } from "react";
import type { Role } from "@synan/contracts/enums";
import { ROLE_COPY } from "@synan/contracts/copy";
import type { StaffRow } from "@synan/mock/command";
import { ActionButton, Button, Dialog, Field, Select, TextInput } from "@synan/ui/components";
import { Notice, errorCopy, fieldErrors } from "../kit";
import { configure } from "../live/backend";

const ROLE_ORDER: Role[] = [
  "security_staff",
  "desk_clerk",
  "supervisor",
  "organiser",
  "admin",
  "speaker",
  "crew",
];

const ROLE_OPTIONS = ROLE_ORDER.map((role) => ({
  value: role,
  label: ROLE_COPY[role].label,
  description: ROLE_COPY[role].description,
}));

type Errors = { email?: string; display_name?: string; role?: string };

export function InviteStaffDialog({
  open,
  defaultRole = "security_staff",
  onClose,
  onInvited,
}: {
  open: boolean;
  defaultRole?: Role;
  onClose: () => void;
  onInvited: (member: StaffRow) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>(defaultRole);
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [failure, setFailure] = useState("Didn't work — try again");
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setEmail("");
    setRole(defaultRole);
    setErrors({});
    setProblem(null);
    setFailure("Didn't work — try again");
  }, [open, defaultRole]);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const clear = (key: keyof Errors) =>
    errors[key] && setErrors(({ [key]: _gone, ...rest }) => rest);

  const submit = async () => {
    setProblem(null);
    const found: Errors = {};
    const trimmedEmail = email.trim();
    const trimmedName = name.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      found.email = "Enter a valid email address.";
    }
    if (trimmedName.length > 200) {
      found.display_name = "Keep the name under 200 characters.";
    }
    if (Object.keys(found).length > 0) {
      setErrors(found);
      setFailure("Check the marked fields");
      throw new Error("VALIDATION");
    }
    setErrors({});
    try {
      const member = await configure.inviteStaff({
        email: trimmedEmail,
        role,
        ...(trimmedName ? { display_name: trimmedName } : {}),
      });
      timer.current = window.setTimeout(() => onInvited(member), 450);
    } catch (error) {
      const fields = fieldErrors(error);
      if (Object.keys(fields).length > 0) {
        setErrors(fields);
        setFailure("Check the marked fields");
      } else {
        const copy = errorCopy(error);
        setProblem(`${copy.title}. ${copy.message}`);
        setFailure("Didn't work — try again");
      }
      throw error;
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Invite staff member"
      description="We email a one-time activation link (valid 72 hours) so they can set their password and sign in."
      footer={
        <>
          <Button variant="secondary" size="compact" onClick={onClose}>
            Cancel
          </Button>
          <ActionButton
            action={submit}
            doneLabel="Invitation sent"
            failedLabel={failure}
            variant="primary"
            size="compact"
            reward
          >
            Send invitation
          </ActionButton>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(event) => event.preventDefault()}
        aria-label="Invite staff member"
        className="flex flex-col gap-4 px-5 py-4"
      >
        <Field label="Role" id="invite-role" error={errors.role}>
          <Select
            options={ROLE_OPTIONS}
            value={role}
            onChange={(value) => {
              setRole(value);
              clear("role");
            }}
            listMinWidth={320}
          />
        </Field>
        <Field
          label="Email"
          id="invite-email"
          error={errors.email}
          hint={
            role === "security_staff"
              ? "They receive a link to activate in the Gate Scanner."
              : "They receive a link to activate in Admin Command."
          }
        >
          <TextInput
            type="email"
            value={email}
            autoComplete="off"
            autoFocus
            spellCheck={false}
            placeholder="gate1@example.com"
            onChange={(event) => {
              setEmail(event.target.value);
              clear("email");
            }}
          />
        </Field>
        <Field label="Name" id="invite-name" optional error={errors.display_name} hint="Shown in shift lists and audit logs.">
          <TextInput
            value={name}
            maxLength={200}
            autoComplete="off"
            placeholder="e.g. Grace Kato"
            onChange={(event) => {
              setName(event.target.value);
              clear("display_name");
            }}
          />
        </Field>
        <p className="text-12 leading-relaxed text-muted-foreground">
          {role === "security_staff"
            ? "Once invited, you can assign them to a gate shift straight away — even while they activate their account."
            : "Re-inviting someone who has not set a password yet sends a fresh activation link."}
        </p>
        {problem ? <Notice tone="danger">{problem}</Notice> : null}
      </form>
    </Dialog>
  );
}
