/**
 * The Supabase side of Battle.net sign-in (M26-09). The only place the
 * service-role key is used: creating the player's auth user, opening their
 * session, recording Blizzard's character list (`claim_characters` is granted
 * to `service_role` only and takes the player as `p_player`, so a player's
 * session cannot call it), the 30-day purge, sign-out, and deleting the account. What a
 * page shows the player is read under their own session (`account.ts`).
 *
 * The key (`SUPABASE_SERVICE_ROLE_KEY`) is set in Vercel and `.env`, never
 * sent to the browser, and never logged. Not exercised by the unit tests,
 * which use a stand-in `PlayerStore`; it is checked by hand once the owner
 * has registered the Battle.net client (a manual script, never CI).
 */

import "server-only";

import { createClient } from "@supabase/supabase-js";

import { playerClient } from "./account";
import type { PlayerStore } from "./bnetauth";
import { supabaseConfig } from "./data";

type Env = Record<string, string | undefined>;

function ours(meta: unknown): boolean {
  return typeof meta === "object" && meta !== null && (meta as Record<string, unknown>).wowlab_bnet === true;
}

const OPTS = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } as const;

export function playerStore(env: Env = process.env): PlayerStore | null {
  const config = supabaseConfig(env);
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  if (!config || !serviceKey) return null;
  const admin = createClient(config.url, serviceKey, OPTS);
  const anon = createClient(config.url, config.publishableKey, OPTS);
  return {
    async signIn(email) {
      // Only an account this route made may be signed in to: a pre-registered
      // e-mail account on the same address must not be taken over. The Supabase
      // project must also have e-mail sign-up and the e-mail provider off
      // (docs/SETUP.md).
      const made = await admin.auth.admin.createUser({
        email,
        email_confirm: true,
        app_metadata: { wowlab_bnet: true },
      });
      if (made.error && made.error.code !== "email_exists") throw new Error("createUser");
      const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
      if (link.error) throw new Error("generateLink");
      const hash = link.data.properties.hashed_token;
      if (!hash || !ours(link.data.user.app_metadata)) throw new Error("generateLink");
      const opened = await anon.auth.verifyOtp({ type: "magiclink", token_hash: hash });
      if (opened.error) throw new Error("verifyOtp");
      const s = opened.data.session;
      const user = opened.data.user;
      if (!s || !user || !ours(user.app_metadata)) throw new Error("verifyOtp");
      return {
        session: { accessToken: s.access_token, expiresIn: s.expires_in },
        userId: user.id,
      };
    },
    async claim(userId, chars) {
      // Service role: the list is the server's own read of Blizzard's answer,
      // and the player's session cannot call this function.
      const r = await admin.rpc("claim_characters", {
        p_player: userId,
        chars: chars.map((c) => ({ region: c.region, first: c.first, second: c.second })),
      });
      if (r.error) throw new Error("claim_characters");
      return typeof r.data === "number" ? r.data : 0;
    },
    async hasListing(accessToken) {
      const r = await playerClient(config, accessToken).from("bnet_listed").select("id").limit(1);
      if (r.error) throw new Error("bnet_listed");
      return r.data.length > 0;
    },
    async purge() {
      const r = await admin.rpc("purge_stale_claims");
      if (r.error) throw new Error("purge_stale_claims");
      return typeof r.data === "number" ? r.data : 0;
    },
    async deleteAccount(userId) {
      const r = await admin.auth.admin.deleteUser(userId);
      if (r.error) throw new Error("deleteUser");
    },
    async signOut(accessToken) {
      // "local": this session and its refresh token, not the player's other browsers.
      const r = await admin.auth.admin.signOut(accessToken, "local");
      if (r.error) throw new Error("signOut");
    },
    async userOf(accessToken) {
      const r = await anon.auth.getUser(accessToken);
      return r.error ? null : r.data.user.id;
    },
  };
}
