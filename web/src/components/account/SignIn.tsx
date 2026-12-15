import { FAILURE_WORDS, type Failure } from "@/lib/bnetauth";

/** The words for `?signin=<word>`, or null for anything this site did not say. */
export function failureWords(word: string | undefined): string | null {
  return word !== undefined && Object.hasOwn(FAILURE_WORDS, word) ? FAILURE_WORDS[word as Failure] : null;
}

export function SignInFailure({ word }: { word: string | undefined }) {
  const words = failureWords(word);
  return words === null ? null : (
    <p role="alert" data-testid="signin-failure">
      {words}
    </p>
  );
}

/** A plain link: the start route sets the state cookie and redirects. */
export function SignInButton() {
  return (
    <p>
      {/* Not next/link: this is a route handler that leaves the site. */}
      <a className="button" href="/api/auth/bnet/start" data-testid="signin">
        Sign in with Battle.net
      </a>
    </p>
  );
}
