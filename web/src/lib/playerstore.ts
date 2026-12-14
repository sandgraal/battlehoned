/**
 * The Supabase side of Battle.net sign-in (M26-09). The only place the
 * service-role key is used: creating the player's auth user, opening their
 * session, and deleting the account. Everything else, including claiming
 * characters, runs under the player's own session (`claim_characters` is
 * granted to `authenticated` and uses `auth.uid()`).
 *
 * The key (`SUPABASE_SERVICE_ROLE_KEY`) is set in Vercel and `.env`, never
 * sent to the browser, and never logged. Not exercised by the unit tests,
 * which use a stand-in `PlayerStore`; it is checked by hand once the owner
 * has registered the Battle.net client (a manual script, never CI).
 */

import { createClient } from "@supabase/supabase-js";

import type { ClaimedCharacter, PlayerStore } from "./bnetauth";
import { supabaseConfig } from "./data";

type Env = Record<string, string | undefined>;

const OPTS = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } as const;

export function playerStore(env: Env = process.env): PlayerStore | null {
  const config = supabaseConfig(env);
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  if (!config || !serviceKey) return null;
  const admin = createClient(config.url, serviceKey, OPTS);
  const anon = createClient(config.url, config.publishableKey, OPTS);
  return {
    async signIn(email) {
      const made = await admin.auth.admin.createUser({ email, email_confirm: true });
      // An existing player is the expected case; any other error is a failure.
      if (made.error && !/already|registered|exists/i.test(made.error.message)) throw new Error("createUser");
      const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
      if (link.error) throw new Error("generateLink");
      const hash = link.data.properties.hashed_token;
      if (!hash) throw new Error("generateLink");
      const opened = await anon.auth.verifyOtp({ type: "magiclink", token_hash: hash });
      const s = opened.data.session;
      if (opened.error || !s) throw new Error("verifyOtp");
      const own = createClient(config.url, config.publishableKey, {
        ...OPTS,
        global: { headers: { Authorization: `Bearer ${s.access_token}` } },
      });
      return {
        session: { accessToken: s.access_token, refreshToken: s.refresh_token, expiresIn: s.expires_in },
        async claim(chars: ClaimedCharacter[]) {
          const r = await own.rpc("claim_characters", { chars });
          if (r.error) throw new Error("claim_characters");
          return typeof r.data === "number" ? r.data : 0;
        },
      };
    },
    async deleteAccount(userId) {
      const r = await admin.auth.admin.deleteUser(userId);
      if (r.error) throw new Error("deleteUser");
    },
    async userOf(accessToken) {
      const r = await anon.auth.getUser(accessToken);
      return r.error ? null : r.data.user.id;
    },
  };
}
