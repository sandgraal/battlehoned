/** Constructed computers and sends for the demo preview; no real rows. */

export const DEMO_DEVICES = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    created_at: "2026-12-10T18:00:00Z",
    last_seen_at: "2026-12-14T12:00:00Z",
    revoked_at: null,
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    created_at: "2026-12-12T09:30:00Z",
    last_seen_at: null,
    revoked_at: null,
  },
];

export const DEMO_LOG = [
  {
    id: 2,
    device_id: "00000000-0000-4000-8000-000000000001",
    received_at: "2026-12-14T12:00:00Z",
    scopes: ["reports"],
    matches: 0,
    characters: 0,
    reports: 12,
    crew: 0,
    packet_bytes: 48_210,
  },
  {
    id: 1,
    device_id: "00000000-0000-4000-8000-000000000001",
    received_at: "2026-12-13T21:04:00Z",
    scopes: ["matches", "gear_talents"],
    matches: 3,
    characters: 1,
    reports: 0,
    crew: 0,
    packet_bytes: 9_114,
  },
];
