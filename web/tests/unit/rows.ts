// Constructed: a row shaped like the database's public_recap(recap_id)
// result (the public_recaps view's columns). Not a capture.
export function constructedRow(): Record<string, unknown> {
  return {
    id: "0b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a",
    character_claimed: true,
    character_name: "Tinkerspark",
    character_realm: "Demo Realm",
    character_region: "us",
    character_class: "Mage",
    character_level: 29,
    map_name: "Warsong Gulch",
    kind: "battleground",
    bracket: "20-29",
    level: 29,
    started_at: "2026-12-13T21:04:00Z",
    duration_seconds: 1142,
    result: "win",
    status: "final",
    damage: 48210,
    healing: 6120,
    killing_blows: 6,
    deaths: 2,
    classes: [
      { class_name: "Warrior", opponents: 2, wins: 3, losses: 1 },
      { class_name: "Rogue", opponents: 1, wins: 0, losses: 1 },
    ],
    team_score: { player_team: 3, enemy_team: 1 },
  };
}
