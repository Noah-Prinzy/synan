/**
 * D11 · Staff & shifts `/staff` (docs/06 §2.3; docs/01 §3).
 *
 * Lists every staff account in the organisation, their role and second-factor status, and lets
 * admins invite new staff (security staff for gate scanners, desk clerks, supervisors, organisers,
 * admins, speakers and crew). Gate shifts are assigned per event under Events → <Event> → Staff.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import type { Role } from "@synan/contracts/enums";
import { ROLE_COPY } from "@synan/contracts/copy";
import { Badge, Button, cn } from "@synan/ui/components";
import { formatNumber } from "@synan/ui/data";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  PageHeader,
  Table,
  Td,
  Th,
  linkClass,
  rowClass,
  useDocumentTitle,
  useResource,
} from "../kit";
import { configure } from "../live/backend";
import { useCommand } from "../live/context";
import { InviteStaffDialog } from "./invite-staff-dialog";

const ROLE_ORDER: Record<Role, number> = {
  security_staff: 0,
  desk_clerk: 1,
  supervisor: 2,
  organiser: 3,
  admin: 4,
  speaker: 5,
  crew: 6,
};

export default function StaffPage() {
  useDocumentTitle("Staff & shifts");
  const { event } = useCommand();
  const staff = useResource(() => configure.staff(), []);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [defaultRole, setDefaultRole] = useState<Role>("security_staff");
  const [notice, setNotice] = useState<string | null>(null);

  const sorted = useMemo(() => {
    if (staff.status !== "ready") return [];
    return [...staff.data].sort(
      (a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.name.localeCompare(b.name),
    );
  }, [staff]);

  const securityCount = sorted.filter((s) => s.role === "security_staff").length;

  const openInvite = (role: Role = "security_staff") => {
    setDefaultRole(role);
    setNotice(null);
    setInviteOpen(true);
  };

  return (
    <div className="flex min-h-full flex-col pb-10">
      <PageHeader
        code="D11"
        title="Staff & shifts"
        meta={
          staff.status === "ready" ? (
            <>
              <span className="font-mono tabular-nums">{formatNumber(sorted.length)}</span>{" "}
              {sorted.length === 1 ? "person" : "people"} ·{" "}
              <span className="font-mono tabular-nums">{formatNumber(securityCount)}</span> security staff
            </>
          ) : undefined
        }
        actions={
          <Button variant="primary" size="compact" onClick={() => openInvite("security_staff")}>
            <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
            Invite staff
          </Button>
        }
      />

      <div className="mx-auto flex w-full max-w-260 flex-col gap-5 px-4 pt-5 sm:px-6">
        {notice ? <Notice>{notice}</Notice> : null}

        {staff.status === "ready" && securityCount === 0 ? (
          <Notice tone="warning">
            <span>
              No security staff accounts yet. Only <strong>Security staff</strong> can operate a Gate Scanner and be assigned to gate shifts — invite at least one person with the Security staff role.
            </span>
          </Notice>
        ) : null}

        {event ? (
          <p className="text-12 text-muted-foreground">
            Gate shifts for <strong>{event.title}</strong> are managed in{" "}
            <Link to={`/events/${event.id}/staff`} className={linkClass}>
              {event.title} → Staff
            </Link>
            .
          </p>
        ) : null}

        {staff.status === "loading" ? <LoadingState label="Loading staff…" rows={5} /> : null}
        {staff.status === "error" ? (
          <ErrorState title="Could not load staff" error={staff.error} onRetry={() => staff.reload()} />
        ) : null}

        {staff.status === "ready" && sorted.length === 0 ? (
          <EmptyState
            title="No staff yet"
            action={
              <Button variant="primary" size="compact" onClick={() => openInvite("security_staff")}>
                <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
                Invite staff
              </Button>
            }
          >
            <p>Invite security staff to operate gate scanners, desk clerks for wristband desks, or organisers to manage events.</p>
          </EmptyState>
        ) : null}

        {staff.status === "ready" && sorted.length > 0 ? (
          <Table label="Staff members">
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Email</Th>
                <Th fit>Role</Th>
                <Th fit>Second factor</Th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((member) => (
                <tr key={member.id} className={rowClass}>
                  <Td className="font-medium">{member.name}</Td>
                  <Td className="font-mono text-12 text-muted-foreground">{member.email}</Td>
                  <Td fit>
                    <Badge tone={member.role === "security_staff" ? "brand" : "neutral"} className="text-11">
                      {ROLE_COPY[member.role].label}
                    </Badge>
                  </Td>
                  <Td fit>
                    <span className={cn("text-12", member.mfa_enrolled ? "text-foreground" : "text-muted-foreground")}>
                      {member.mfa_enrolled ? "Enrolled" : "Not set"}
                    </span>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : null}
      </div>

      <InviteStaffDialog
        open={inviteOpen}
        defaultRole={defaultRole}
        onClose={() => setInviteOpen(false)}
        onInvited={(member) => {
          setInviteOpen(false);
          setNotice(
            `Invitation emailed to ${member.email} (${ROLE_COPY[member.role].label}). They can activate their account from the link in their inbox.`,
          );
          staff.reload(true);
        }}
      />
    </div>
  );
}
