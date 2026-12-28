import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getActor, AuthorizationError } from "@/lib/auth";
import { CapacityExceededError } from "@/services/capacity";

type Actor = NonNullable<Awaited<ReturnType<typeof getActor>>>;

/**
 * Shared server-action executor: runs the work, revalidates the module page,
 * then redirects back with a flash message (success or the error text) so the
 * operator always sees the outcome.
 */
export async function runAction(
  path: string,
  fn: (actor: Actor) => Promise<string>,
): Promise<void> {
  let message: string;
  try {
    const actor = await getActor();
    if (!actor) message = "Not signed in.";
    else message = await fn(actor);
  } catch (err) {
    if (err instanceof AuthorizationError) message = err.message;
    else if (err instanceof CapacityExceededError) message = `Capacity: ${err.message}`;
    else message = err instanceof Error ? err.message : "Action failed.";
  }
  revalidatePath(path);
  redirect(`${path}${path.includes("?") ? "&" : "?"}msg=${encodeURIComponent(message)}`);
}

export function fd(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}
