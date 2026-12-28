# Authentication & identity in Greymatter

Greymatter separates **identity** (who you are) from **membership** (what you
may do in a tenant).

## Production: Clerk

When `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` are set, the
console uses Clerk sessions:

- `middleware.ts` routes requests through `clerkMiddleware` and protects the
  console routes.
- `src/lib/auth.ts` resolves the Clerk user id → member row (single lookup).
- A Clerk user with no member row is not admitted: membership is an explicit,
  auditable decision.

## Development/tests: deterministic dev identity

Without Clerk keys the console falls back to a local identity provider:

- **UI**: `/sign-in` lists seeded members; selecting one sets the
  `gm_dev_member` httpOnly cookie. `devSignOutAction` clears it.
- **API/tests**: send `x-dev-member-id: <memberId>`; `getApiActor` resolves it.

Every sign-in writes an `auth.dev_sign_in` audit event. The dev path exists so
the full product is usable with zero external services; production deployments
configure Clerk and the fallback stays dormant.

## Roles

| Role | Rank | Can do |
| --- | --- | --- |
| auditor | 1 | Read everything, run verifications, export evidence |
| reviewer | 2 | + approve/reject sentences and documents |
| operator | 3 | + create/revise/submit sentences, tickets, documents, gates, runbooks, shutters, breakers, dead-letter recovery, reserved-action lifecycle |
| owner | 4 | + settings, start/complete handovers |

`requireRole(actor, min)` enforces rank; `requireApprovalRole` additionally
restricts approvals to reviewer/owner. `AuthorizationError` maps to HTTP 403.
Reserved actions additionally require a **human** actor type — an agent cannot
authorize even with a member session (`BR-RES-002`).
