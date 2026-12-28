import { withApi, jsonOk } from "@/lib/api";
import { searchAuditEvents } from "@/services/audit";

export const dynamic = "force-dynamic";

/** Search the tenant's audit events. Order is always by chain sequence. */
export const GET = withApi("auditor", async ({ actor, req }) => {
  const url = new URL(req.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const events = await searchAuditEvents({
    tenantId: actor.tenantId,
    eventType: url.searchParams.get("eventType") ?? undefined,
    resourceType: url.searchParams.get("resourceType") ?? undefined,
    actorType: (url.searchParams.get("actorType") as "human" | "agent" | "system" | null) ?? undefined,
    from: from ? new Date(from) : undefined,
    to: to ? new Date(to) : undefined,
    search: url.searchParams.get("q") ?? undefined,
    limit: Math.min(Number(url.searchParams.get("limit") ?? 200), 1000),
  });
  return jsonOk({ events });
});
