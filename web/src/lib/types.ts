/**
 * Interim types for the match summary packet (M26-04).
 *
 * M26-05 generates the real ones from the Pydantic models into
 * `src/generated/sync.ts` (ADR-0051: the site never defines a packet shape of
 * its own). These are shaped to match the M26-05 ticket text, in snake_case as
 * Pydantic exports them, so the swap is an import change: every module imports
 * the packet types from here, and only here.
 */

/** The battleground's outcome for the player's side. */
export type MatchResult = "win" | "loss" | "draw" | "unknown";

/**
 * Provisional while the exit ZONE_CHANGE has not reached the log; final once
 * it has (ADR-0050, amendment of 2026-12-13). A final summary replaces the
 * provisional one in place.
 */
export type RecapStatus = "provisional" | "final";

export type Faction = "Alliance" | "Horde";

/** The client's class tokens, as the combat log and the scoreboard give them. */
export type ClassToken =
  | "WARRIOR"
  | "PALADIN"
  | "HUNTER"
  | "ROGUE"
  | "PRIEST"
  | "SHAMAN"
  | "MAGE"
  | "WARLOCK"
  | "DRUID";

/** The uploader's own character. */
export interface PlayerRef {
  name: string;
  realm: string;
  /** Null until a synced snapshot names the class. */
  class: ClassToken | null;
  /** Null for a synced match: the packet names no faction. */
  faction: Faction | null;
  level: number | null;
}

/** The player's own figures for the match. */
export interface PlayerStats {
  damage: number;
  healing: number;
  killing_blows: number;
  deaths: number;
}

/** One death of the player: who, with what, and when (seconds from the start). */
export interface DeathRecord {
  at_s: number;
  killer_name: string;
  killer_class: ClassToken;
  ability: string;
}

/** The player's record against one opponent in this match. */
export interface OpponentRecord {
  name: string;
  realm: string;
  class: ClassToken | null;
  /** Times the player killed this opponent (killing blows). */
  kills: number;
  /** Times this opponent killed the player. */
  deaths: number;
}

/** The player's record against one class in this match. */
export interface ClassRecord {
  class: ClassToken;
  kills: number;
  deaths: number;
}

/** One battleground match, as the companion summarises it. */
export interface MatchSummary {
  schema_version: 1;
  match_id: string;
  status: RecapStatus;
  /** The battleground's name, as the client gives it. */
  map: string;
  /** The level bracket, e.g. "20-29"; discovered, never assumed. */
  bracket: string;
  result: MatchResult;
  /** ISO 8601, UTC. */
  started_at: string;
  duration_s: number;
  player: PlayerRef;
  stats: PlayerStats;
  killed_by: DeathRecord[];
  opponents: OpponentRecord[];
  classes: ClassRecord[];
}

// ─── What the public sees (ADR-0050 decision 7) ─────────────────────────────

/** A death as the public sees it: the killer's class, never their name. */
export interface PublicDeath {
  at_s: number;
  killer_class: ClassToken;
  ability: string;
}

/**
 * The character on a public recap. Every field may be missing: the database's
 * public recap leaves the name out for a character nobody has claimed, and
 * does not carry every field the full summary has.
 */
export interface PublicPlayer {
  /** Null for an unclaimed character: the page says "An unclaimed character". */
  name: string | null;
  realm: string | null;
  class: ClassToken | null;
  faction: Faction | null;
  level: number | null;
}

/**
 * A recap as a public page or share card may show it: the player's own
 * figures and class-level counts only. No field here can hold another
 * player's name; `toPublicRecap` and `publicRecapFromRow` build it field by
 * field.
 */
/** The final score where the scoreboard holds one. */
export interface TeamScore {
  player_team: number;
  enemy_team: number;
}

export interface PublicRecap {
  match_id: string;
  status: RecapStatus;
  map: string;
  bracket: string | null;
  result: MatchResult;
  started_at: string;
  duration_s: number;
  player: PublicPlayer;
  stats: PlayerStats;
  /** Empty when the source keeps who killed the player private. */
  killed_by: PublicDeath[];
  classes: ClassRecord[];
  /** How many opponents the summary names; the count only. */
  opponent_count: number;
  team_score: TeamScore | null;
}
