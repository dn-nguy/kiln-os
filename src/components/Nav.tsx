"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  ["/time", "Time"],
  ["/invoices", "Invoices"],
  ["/clients", "Clients and leads"],
  ["/bills", "Contractor bills"],
  ["/subscriptions", "Subscriptions"],
] as const;

export default function Nav() {
  const path = usePathname();
  return (
    <>
      {items.map(([href, label]) => {
        const on = path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className={`block rounded-md px-3 py-2.5 text-sm ${on ? "bg-[#3A4652] font-semibold text-white" : "font-medium text-[#D5DAE0]"}`}
          >
            {label}
          </Link>
        );
      })}
    </>
  );
}
