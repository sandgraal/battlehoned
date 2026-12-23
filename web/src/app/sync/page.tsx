import type { Metadata } from "next";

import { LoginCode } from "@/components/account/LoginCode";
import { SignInButton } from "@/components/account/SignIn";
import { loadSyncData } from "@/components/sync/data";
import { DEMO_SITE } from "@/components/sync/demo";
import { Devices, Doctor, McpLog, Settings, SyncLog } from "@/components/sync/Panels";
import { doctorFits, mcpFits } from "@/components/sync/views";
import type { ReportKind } from "@/generated/reports";
import { companionSite } from "@/lib/companion";
import { supabaseConfig } from "@/lib/data";
import { getPlayerReports, type LoadedReport } from "@/lib/reportstore";

import "../c/character.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Sync and setup" };

// `mcp log` joins the synced kinds with M27-03; until then no row has it and
// the panel says so.
const MCP = "mcp log" as ReportKind;

const NONE: LoadedReport<unknown> = {
  report: null,
  synced_at: null,
  unreadable: false,
};
const UNREAD: LoadedReport<unknown> = {
  report: null,
  synced_at: null,
  unreadable: true,
};

async function reports(): Promise<{
  doctor: LoadedReport<unknown>;
  mcp: LoadedReport<unknown>;
}> {
  try {
    const result = await getPlayerReports<ReportKind>(["doctor", MCP], {
      checks: { doctor: doctorFits, [MCP]: mcpFits },
    });
    if (result.kind !== "ok") return { doctor: NONE, mcp: NONE };
    const all: Record<string, LoadedReport<unknown>> = result.reports;
    return { doctor: all.doctor ?? NONE, mcp: all[MCP] ?? NONE };
  } catch {
    return { doctor: UNREAD, mcp: UNREAD };
  }
}

export default async function SyncAndSetupPage() {
  const data = await loadSyncData();
  if (data.kind === "signed-out") {
    return (
      <div className="page-head" data-testid="signed-out">
        <h1>Sync and setup</h1>
        <p>Sign in to see your computers and what they sent. Only you can see them.</p>
        <SignInButton />
      </div>
    );
  }
  const config = supabaseConfig(process.env);
  const site = data.demo ? DEMO_SITE : config ? companionSite(config) : null;
  const { doctor, mcp } = await reports();
  return (
    <div data-testid="sync-page">
      <header className="page-head">
        <p className="private-note" data-testid="private-note">
          <span aria-hidden="true">🔒</span> Only you see this page.
          {data.demo ? " In this preview the computers and sends are made up." : null}
        </p>
        <h1>Sync and setup</h1>
        <p className="muted">Your computers, what they sent and how to set them up.</p>
      </header>
      <Devices devices={data.devices} canRemove={!data.demo} />
      <section className="panel" id="setup" data-testid="sync-setup">
        <h2>Set up your computer</h2>
        <LoginCode site={site} />
      </section>
      <SyncLog log={data.log} devices={data.devices} />
      <Settings />
      <Doctor loaded={doctor} />
      <McpLog loaded={mcp} />
    </div>
  );
}
