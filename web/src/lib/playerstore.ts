/**
 * The Supabase side of Battle.net sign-in (M26-09). The only place the
 * service-role key is used: creating the player's auth user, opening their
 * session, recording Blizzard's character list (`claim_characters` is granted
 * to `service_role` only and takes the player as `p_player`, so a player's
 * session cannot call it), the 30-day purge, sign-out, removing a player's art files, and deleting the account. What a
 * page shows the player is read under their own session (`account.ts`).
 *
 * The key (`SUPABASE_SERVICE_ROLE_KEY`) is set in Vercel and `.env`, never
 * sent to the browser, and never logged. Not exercised by the unit tests,
 * which use a stand-in `PlayerStore`; it is checked by hand once the owner
 * has registered the Battle.net client (a manual script, never CI).
 */

import "server-only";

import { randomUUID } from "node:crypto";

import { createClient } from "@supabase/supabase-js";

import { playerClient } from "./account";
import { removePlayerArt, sweepArtOrphans, type ArtBucket } from "./artstorage";
import { serverLog, StoreError, type Log, type PlayerStore } from "./bnetauth";
import { supabaseConfig } from "./data";
import type { ArtStore } from "./artroutes";

type Env = Record<string, string | undefined>;

function ours(meta: unknown): boolean {
  return typeof meta === "object" && meta !== null && (meta as Record<string, unknown>).wowlab_bnet === true;
}

/** Supabase says the token or its session is no good, as opposed to not answering. */
function refused(error: { status?: number }): boolean {
  return error.status === 401 || error.status === 403 || error.status === 404;
}

const OPTS = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } as const;

/** The service-role client, or null when the site is not set up for it. */
function serviceClient(env: Env, log: Log, what: string) {
  const config = supabaseConfig(env);
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  if (!config || !serviceKey) return null;
  // The publishable key in the service key's place answers every admin call
  // with 401, after the player has already signed in at Battle.net.
  if (serviceKey.startsWith("sb_publishable_") || serviceKey === config.publishableKey) {
    log(`${what}: SUPABASE_SERVICE_ROLE_KEY holds the publishable key, not the service-role (secret) key`);
    return null;
  }
  return { config, admin: createClient(config.url, serviceKey, OPTS) };
}

/**
 * Writing a picture (M27-06): the one place a player-art object is created.
 * A player has no insert policy on the bucket, so the site's server writes the
 * already re-encoded bytes, into the folder of the id the verified session
 * gave it. Not exercised by the unit tests (they use a stand-in `ArtStore`).
 */
export function artStore(env: Env = process.env, log: Log = serverLog): ArtStore | null {
  const made = serviceClient(env, log, "player art");
  if (!made) return null;
  return {
    async put(userId, bytes) {
      const id = randomUUID();
      const r = await made.admin.storage
        .from("player-art")
        .upload(`${userId}/${id}`, bytes, { contentType: "image/webp", upsert: false });
      if (r.error) throw new Error("art put");
      return id;
    },
    async remove(userId, id) {
      // Exactly the object just written, by its full path.
      const r = await made.admin.storage.from("player-art").remove([`${userId}/${id}`]);
      if (r.error) throw new Error("art remove");
    },
  };
}

export function playerStore(env: Env = process.env, log: Log = serverLog): PlayerStore | null {
  const made = serviceClient(env, log, "bnet sign-in");
  if (!made) return null;
  const { config, admin } = made;
  const bucket: ArtBucket = {
    async list(folder) {
      const r = await admin.storage.from("player-art").list(folder, { limit: 100, offset: 0 });
      if (r.error) throw new Error("art list");
      // A sub-folder or placeholder comes back with a null id and cannot be removed by name.
      return r.data.filter((o) => o.id !== null).map((o) => o.name);
    },
    async remove(paths) {
      const r = await admin.storage.from("player-art").remove(paths);
      if (r.error) throw new Error("art remove");
      return r.data.length;
    },
  };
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
      if (made.error && made.error.code !== "email_exists") throw new StoreError("createUser", made.error);
      const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
      if (link.error) throw new StoreError("generateLink", link.error);
      const hash = link.data.properties.hashed_token;
      if (!hash) throw new StoreError("generateLink", { code: "no-token" });
      if (!ours(link.data.user.app_metadata)) throw new StoreError("generateLink", { code: "not-ours" });
      const opened = await anon.auth.verifyOtp({ type: "magiclink", token_hash: hash });
      if (opened.error) throw new StoreError("verifyOtp", opened.error);
      const s = opened.data.session;
      const user = opened.data.user;
      if (!s || !user) throw new StoreError("verifyOtp", { code: "no-session" });
      if (!ours(user.app_metadata)) throw new StoreError("verifyOtp", { code: "not-ours" });
      return {
        session: { accessToken: s.access_token, expiresIn: s.expires_in, refreshToken: s.refresh_token },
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
      if (r.error) throw new StoreError("claim_characters", { status: r.status, code: r.error.code });
      return typeof r.data === "number" ? r.data : 0;
    },
    async hasListing(accessToken) {
      const r = await playerClient(config, accessToken).from("bnet_listed").select("id").limit(1);
      if (r.error) throw new StoreError("bnet_listed", { status: r.status, code: r.error.code });
      return r.data.length > 0;
    },
    async purge() {
      const r = await admin.rpc("purge_stale_claims");
      if (r.error) throw new Error("purge_stale_claims");
      return typeof r.data === "number" ? r.data : 0;
    },
    async removeArt(userId) {
      await removePlayerArt(bucket, userId);
    },
    async sweepArt() {
      const r = await admin.rpc("art_orphans");
      if (r.error) throw new Error("art_orphans");
      return sweepArtOrphans(Array.isArray(r.data) ? (r.data as string[]) : [], bucket);
    },
    async deleteAccount(userId) {
      const r = await admin.auth.admin.deleteUser(userId);
      if (r.error) throw new Error("deleteUser");
    },
    async signOut(accessToken) {
      // "local": this session and its refresh token, not the player's other browsers.
      const r = await admin.auth.admin.signOut(accessToken, "local");
      if (r.error && !refused(r.error)) throw new Error("signOut");
    },
    async userOf(accessToken) {
      const r = await anon.auth.getUser(accessToken);
      if (!r.error) return r.data.user.id;
      if (refused(r.error)) return null;
      throw new StoreError("getUser", r.error);
    },
  };
}
