"use client";

import { toast } from "sonner";
import { ConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";
import { count } from "@/lib/format";
import { giveFullPoints, type UngradedWork } from "@/lib/full-points";
import { type GradingSetup, pointCriteria } from "@/lib/grading";

/**
 * On an assignment graded by points, saves a full-points draft for the latest
 * attempt of every student or team nobody has graded. Release all drafts
 * releases them.
 */
export function FullPointsButton({
  item,
  setup,
  work,
  onDone,
}: {
  item: string;
  setup: GradingSetup;
  work: readonly UngradedWork[];
  onDone: () => void;
}) {
  if (
    setup.method !== "POINTS" ||
    pointCriteria(setup.criteria).length === 0 ||
    work.length === 0
  )
    return null;

  async function run() {
    const { saved, skipped } = await giveFullPoints(item, setup, work);
    const said = `${count(saved, "draft")} saved`;
    if (skipped > 0) toast.error(`${said}, ${skipped} skipped`);
    else toast.success(said);
    onDone();
  }

  return (
    <ConfirmAction
      title={`Give full points to ${count(work.length, "ungraded submission")}?`}
      description="The latest attempt of each gets a draft with full points. Students see nothing until the drafts are released."
      confirmLabel="Give full points"
      onConfirm={run}
      trigger={
        <Button size="sm" variant="outline" className="w-full sm:w-auto">
          Give full points ({work.length})
        </Button>
      }
    />
  );
}
