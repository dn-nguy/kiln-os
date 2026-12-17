import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import { createClient } from "@/lib/supabase/server";

// Every page here needs the signed-in user, so nothing is prerendered.
export const instant = false;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");
  const { data: allowed } = await supabase.rpc("am_i_allowed");
  if (!allowed) {
    return (
      <main className="min-h-screen grid place-items-center p-8 text-center">
        <p>This account does not have access to Kiln OS.</p>
      </main>
    );
  }
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <nav aria-label="Main" className="flex gap-1 overflow-x-auto bg-ink p-3 md:w-52 md:flex-col md:p-4">
        <div className="hidden px-3 pb-4 pt-1 text-lg font-bold text-white md:block">Kiln OS</div>
        <Nav />
      </nav>
      <main className="min-w-0 flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
