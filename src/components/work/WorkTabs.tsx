import Link from "next/link";
import { cn } from "@/lib/cn";

const TABS = [
  { id: "projects", label: "Projects", href: "/work" },
  { id: "gallery", label: "Gallery", href: "/gallery" },
] as const;

/*
  Work is one menu entry with two views: finished projects with their story,
  and every single piece. Each view keeps its own address, so old links and
  search results still land where they did.
*/
export default function WorkTabs({ active }: { active: (typeof TABS)[number]["id"] }) {
  return (
    <nav aria-label="Work" className="mb-10 flex gap-8 border-b border-line">
      {TABS.map((tab) => {
        const current = tab.id === active;
        return (
          <Link
            key={tab.id}
            href={tab.href}
            data-cursor="view"
            aria-current={current ? "page" : undefined}
            className={cn(
              "label -mb-px border-b py-3 transition-colors duration-[var(--duration-fast)]",
              current ? "border-accent text-ink" : "border-transparent hover:text-ink",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
