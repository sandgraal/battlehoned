import { NextResponse } from "next/server";

import { AiEnvError, loadAiEnv } from "@/lib/ai/env";
import { createAiLogger } from "@/lib/ai/logging";

/**
 * Health / readiness route for the AI subsystem: `GET /api/ai/health`.
 *
 * It reports only non-secret configuration — the pinned model id, whether an
 * Anthropic key is present, which rate-limit backend is configured, and the
 * request/output caps. It never returns, and never logs, the key or the
 * Upstash token: it reads {@link loadAiEnv}'s `config` half and ignores the
 * `secrets` half entirely.
 *
 * The Node runtime: the logger uses `node:crypto`.
 *
 * `force-static`, deliberately. The GitHub Pages workflow builds this app with
 * `output: "export"` (it anticipates M5's AI routes and notes they "need
 * Vercel"), and Next refuses any non-static route under an export build — a
 * `force-dynamic` route fails that build and would break the deploy on `main`.
 * A route segment config must also be a static literal, so the directive
 * cannot branch on the build target. The subsystem's configuration is derived
 * only from environment variables, which are fixed per deployment, so a
 * per-deploy snapshot is faithful: the route is rebuilt (and re-reads env)
 * on every deploy. The response never depends on request data. See the ticket
 * report for the dynamic-route alternative, which needs a harness change to
 * exclude `app/api` from the Pages export.
 */
export const runtime = "nodejs";
export const dynamic = "force-static";

const ROUTE = "/api/ai/health";

export function GET(): NextResponse {
  const logger = createAiLogger();

  try {
    const { config } = loadAiEnv();
    logger.log({
      event: "ai.health",
      route: ROUTE,
      method: "GET",
      status: 200,
      model: config.model,
      outcome: config.anthropicConfigured ? "configured" : "unconfigured",
    });
    return NextResponse.json({
      status: "ok",
      ai: {
        configured: config.anthropicConfigured,
        model: config.model,
      },
      rateLimit: {
        backend: config.rateLimitBackend,
        max: config.rateLimit.max,
        windowMs: config.rateLimit.windowMs,
      },
      limits: {
        maxRequestBytes: config.maxRequestBytes,
        maxOutputTokens: config.maxOutputTokens,
      },
    });
  } catch (error) {
    // An `AiEnvError` names the offending variables, never their values, so it
    // is safe to surface. Anything else is reported without its message.
    const detail = error instanceof AiEnvError ? error.message : "AI environment failed to load";
    logger.log({
      event: "ai.health",
      route: ROUTE,
      method: "GET",
      status: 503,
      outcome: "env_invalid",
    });
    return NextResponse.json({ status: "error", detail }, { status: 503 });
  }
}
