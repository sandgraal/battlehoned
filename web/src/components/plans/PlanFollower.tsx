"use client";

import { STARTED } from "@/lib/planfollow";

import { FollowSaid } from "./FollowSaid";
import { useListsSaid } from "./ListsSaid";
import { usePlanFollow } from "./usePlanFollow";

/** The words under a button after its press, kept up to date. */
export function PlanFollower({ id, onEnd }: { id: string; onEnd: () => void }) {
  const { follow, again } = usePlanFollow(id, onEnd);
  return <FollowSaid follow={follow ?? STARTED} again={again} lists={!useListsSaid()} />;
}
