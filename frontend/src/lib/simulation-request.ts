import { z } from "zod";
import type { SimulationReply } from "@/app/api/simulation/route";
import { zSimulationResult } from "@/lib/api/generated/zod.gen";
import { type SimulationFormText, zSimulationText } from "@/lib/simulation";

const zReply = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), result: zSimulationResult }),
  z.object({
    status: z.literal("invalid"),
    fields: z.array(z.enum([...zSimulationText.keyof().options, "form"])),
  }),
  z.object({ status: z.literal("timeout") }),
  z.object({ status: z.literal("failed") }),
]);

/** What a run ends in: the route's reply, or `signedOut` when the session expired. */
export type RunOutcome = SimulationReply | { status: "signedOut" };

/**
 * Sends the form's text to the route. It never throws: an unreachable or unreadable answer is
 * `failed`.
 */
export async function requestSimulation(
  text: SimulationFormText,
): Promise<RunOutcome> {
  try {
    const response = await fetch("/api/simulation", {
      method: "POST",
      body: JSON.stringify(text),
      // a redirect means no session, and following it would post the data again
      redirect: "manual",
    });
    if (response.type === "opaqueredirect") return { status: "signedOut" };
    return zReply.parse(await response.json()) satisfies SimulationReply;
  } catch {
    return { status: "failed" };
  }
}
