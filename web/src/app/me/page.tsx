import type { Metadata } from "next";

import { HistoryView } from "@/components/HistoryView";
import { dataSource } from "@/lib/data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "My matches" };

export default async function MePage() {
  const result = await dataSource().getHistory();
  if (result.kind === "signed-out") {
    return (
      <div className="page-head" data-testid="signed-out">
        <h1>My matches</h1>
        <p>
          Sign-in is not open yet. Invited players will be able to see their match history here
          soon.
        </p>
      </div>
    );
  }
  return <HistoryView history={result.history} />;
}
