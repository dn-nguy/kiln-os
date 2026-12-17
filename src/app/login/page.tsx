"use client";
import { createClient } from "@/lib/supabase/client";

export default function Login() {
  const signIn = () =>
    createClient().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
  return (
    <main className="min-h-screen grid place-items-center bg-ink text-white">
      <div className="text-center space-y-6">
        <h1 className="text-3xl font-bold">Kiln OS</h1>
        <button onClick={signIn} className="rounded-md bg-accent px-5 py-3 font-semibold">
          Sign in with Google
        </button>
      </div>
    </main>
  );
}
