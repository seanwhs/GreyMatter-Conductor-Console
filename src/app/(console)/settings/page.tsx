import { requireActor } from "@/lib/auth";
import { getSettings } from "@/services/settings";
import { updateSettingsAction } from "@/app/actions/settings";
import { PageHeader, Flash } from "@/components/console";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMicros } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string }>;
}) {
  const sp = await searchParams;
  const actor = await requireActor();
  const settings = await getSettings(actor.tenantId);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Operating settings"
        description="Budgets, thresholds and review-unit costs. Every change is audited."
      />
      <Flash msg={sp.msg} />

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>Current values</CardTitle>
          <CardDescription>
            Daily spend ceiling {formatMicros(settings.spendDailyCeilingMicros)} · handover settings documented:{" "}
            {settings.handoverSettingsDocumented ? "yes" : "no"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={updateSettingsAction} className="grid gap-3 text-sm md:grid-cols-2">
            <label className="text-xs text-[var(--color-muted-foreground)]">
              Daily review-unit budget
              <input
                name="capacityBudgetUnits"
                type="number"
                min="1"
                defaultValue={settings.capacityBudgetUnits}
                className="mt-1 w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="text-xs text-[var(--color-muted-foreground)]">
              Warning threshold (units)
              <input
                name="capacityWarnThreshold"
                type="number"
                min="1"
                defaultValue={settings.capacityWarnThreshold}
                className="mt-1 w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="text-xs text-[var(--color-muted-foreground)]">
              Daily spend ceiling (USD)
              <input
                name="spendDailyCeilingUnits"
                type="number"
                step="0.01"
                min="0"
                defaultValue={settings.spendDailyCeilingMicros / 1_000_000}
                className="mt-1 w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="text-xs text-[var(--color-muted-foreground)]">
              Spend warning ratio (0–1)
              <input
                name="spendWarnRatio"
                type="number"
                step="0.05"
                min="0"
                max="1"
                defaultValue={settings.spendWarnRatio}
                className="mt-1 w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="text-xs text-[var(--color-muted-foreground)] md:col-span-2">
              Review-unit costs (JSON, e.g. {"{"}&quot;sentence_approval&quot;: 5{"}"})
              <textarea
                name="reviewUnitsJson"
                rows={3}
                defaultValue={JSON.stringify(settings.reviewUnits, null, 1)}
                className="mt-1 w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2 font-mono text-xs"
              />
            </label>
            <div className="md:col-span-2">
              <button className="rounded-md bg-[var(--color-primary)] px-4 py-2 font-medium text-[var(--color-primary-foreground)] hover:opacity-90">
                Save settings
              </button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
