import { Link } from "react-router-dom";
import { BRAND } from "@synan/ui/brand";
import { ThemeSwitch } from "@synan/ui/components";

const links = [
  { to: "/pass/pair", label: "Bind a wristband" },
  { to: "/account#privacy", label: "Privacy and your data" },
];

/**
 * A quiet footer: muted words, two links and the theme choice. The four places are in the top
 * bar and the bottom bar, so they are not repeated here. Left-aligned like the pages.
 */
export default function SiteFooter() {
  return (
    <footer className="mx-auto flex w-full max-w-360 flex-col gap-4 px-4 pt-20 pb-10 text-13 text-muted-foreground md:flex-row md:flex-wrap md:items-center md:justify-between md:px-8 md:pt-24 md:pb-12 lg:px-14">
      <p>
        {BRAND.name} · times are in each event's local time · © <span className="font-mono">2026</span>
      </p>
      <nav aria-label="More" className="flex flex-wrap gap-x-4">
        {links.map((link) => (
          <Link key={link.to} to={link.to} className="inline-flex min-h-11 items-center hover:text-foreground">
            {link.label}
          </Link>
        ))}
      </nav>
      <ThemeSwitch density="compact" hideLabel label="Appearance" />
    </footer>
  );
}
