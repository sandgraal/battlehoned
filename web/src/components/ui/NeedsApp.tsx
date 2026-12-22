import type { ReactNode } from "react";

import { SignInButton } from "@/components/account/SignIn";
import { SetupNote } from "@/components/ui/SetupNote";
import { getRoster } from "@/lib/roster";

/**
 * What a main page gives, and that it needs the app on the computer, for a
 * visitor with no synced character to show it for (M30-13): one sentence, a
 * button to set up, and the sign-in button when signed out.
 */
export async function NeedsApp({ title, says, adds, children }: { title: string; says: string; adds: string; children?: ReactNode }) {
  const signedOut = (await getRoster()).kind === "signed-out";
  return (
    <div className="page-head" data-testid="needs-app">
      <h1>{title}</h1>
      <p className="page-says" data-testid="page-says">
        {says}
      </p>
      {signedOut ? <SignInButton /> : null}
      <SetupNote adds={adds} />
      {children}
    </div>
  );
}
