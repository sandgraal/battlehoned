// The shell the copied commands are written for (M26-19) is guessed from the
// browser's system when no choice is kept, and the "desktop" project emulates
// Chrome on Windows. Specs that check the POSIX form start from a kept POSIX
// choice, in this origin's localStorage, as a returning macOS visitor would.
const PORT = Number(process.env.WEB_E2E_PORT ?? 3107);

export const POSIX_KEPT = {
  cookies: [],
  origins: [{ origin: `http://127.0.0.1:${PORT}`, localStorage: [{ name: "battlehoned-shell", value: "posix" }] }],
};
