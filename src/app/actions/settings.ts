"use server";

import { runAction, fd as str } from "./action-utils";
import { updateSettings } from "@/services/settings";
import { toMicros } from "@/core/capacity-engine";

export async function updateSettingsAction(fd: FormData): Promise<void> {
  await runAction("/settings", async (actor) => {
    const capacityBudgetUnits = Number(str(fd, "capacityBudgetUnits"));
    const capacityWarnThreshold = Number(str(fd, "capacityWarnThreshold"));
    const ceilingUnits = Number(str(fd, "spendDailyCeilingUnits"));
    const spendWarnRatio = Number(str(fd, "spendWarnRatio"));

    let reviewUnits: Record<string, number> | undefined;
    const raw = str(fd, "reviewUnitsJson");
    if (raw) {
      try {
        reviewUnits = JSON.parse(raw) as Record<string, number>;
      } catch {
        throw new Error("Review-unit costs must be valid JSON.");
      }
    }

    await updateSettings(actor, {
      capacityBudgetUnits:
        Number.isFinite(capacityBudgetUnits) && capacityBudgetUnits > 0 ? capacityBudgetUnits : undefined,
      capacityWarnThreshold:
        Number.isFinite(capacityWarnThreshold) && capacityWarnThreshold > 0 ? capacityWarnThreshold : undefined,
      spendDailyCeilingMicros:
        Number.isFinite(ceilingUnits) && ceilingUnits >= 0 ? toMicros(ceilingUnits) : undefined,
      spendWarnRatio:
        Number.isFinite(spendWarnRatio) && spendWarnRatio >= 0 && spendWarnRatio <= 1 ? spendWarnRatio : undefined,
      reviewUnits,
    });
    return "Settings saved.";
  });
}
