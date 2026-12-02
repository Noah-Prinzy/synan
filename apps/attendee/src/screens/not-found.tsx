import { useEffect } from "react";
import { Link } from "react-router-dom";
import { pageTitle } from "@synan/ui/brand";
import { buttonClass } from "@synan/ui/components";
import { PageHeader, PageShell } from "../components/page";

/** One sentence, two ways out: the events, or your pass. */
export default function NotFound() {
  useEffect(() => {
    document.title = pageTitle("Not found");
  }, []);

  return (
    <PageShell>
      <PageHeader
        label={<span className="font-mono">404</span>}
        title="This page doesn't exist."
        more="The link may be old, or mistyped."
        aside={
          <>
            <Link to="/" className={buttonClass("primary", "md", "min-h-12")}>
              See events
            </Link>
            <Link to="/pass" className={buttonClass("secondary", "md", "min-h-12")}>
              My pass
            </Link>
          </>
        }
      />
    </PageShell>
  );
}
