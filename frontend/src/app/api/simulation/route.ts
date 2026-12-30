import { getLocale } from "next-intl/server";
import { NextResponse, type NextRequest } from "next/server";
import type { SimulationResult } from "@/lib/api/generated";
import { getApiClient } from "@/lib/api/client";
import { type ApiError, attempt } from "@/lib/api/errors";
import { sameOrigin } from "@/lib/same-origin";
import {
  parseSimulationForm,
  type SimulationField,
  zSimulationText,
} from "@/lib/simulation";

/** What a run reports to the form; `form` is a rejection that belongs to no field. */
export type SimulationReply =
  | { status: "ok"; result: SimulationResult }
  | { status: "invalid"; fields: (SimulationField | "form")[] }
  | { status: "timeout" }
  | { status: "failed" };

const reply = (body: SimulationReply): NextResponse =>
  NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });

function replyToError({ info }: ApiError): NextResponse {
  if (info.kind !== "problem") return reply({ status: "failed" });
  if (info.code === "simulation-timeout") return reply({ status: "timeout" });
  if (info.status !== 422) return reply({ status: "failed" });
  const known = zSimulationText.keyof().options;
  const names = (info.detail ?? "").split(",").map((name) => name.trim());
  const fields = names.map((name) => known.find((f) => f === name) ?? "form");
  return reply({ status: "invalid", fields: [...new Set(fields)] });
}

/**
 * Runs a projection from the raw text of the form. The body is private: it is not logged.
 *
 * A route and not a server action on purpose: Next runs server actions one at a time, so this
 * slow call would freeze the privacy and language buttons until it answered.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!sameOrigin(request)) return new NextResponse(null, { status: 403 });
  const text = zSimulationText.safeParse(
    await request.json().catch(() => null),
  );
  if (!text.success) return reply({ status: "invalid", fields: ["form"] });

  const parsed = parseSimulationForm(
    text.data,
    (await getLocale()) === "en-GB" ? "en-GB" : "es-ES",
    new Date().toISOString().slice(0, 10),
  );
  if (!parsed.ok) return reply({ status: "invalid", fields: parsed.fields });

  // outside `attempt`: without a session this redirects to the sign-in page
  const client = await getApiClient();
  const run = await attempt(client.postSimulation(parsed.input));
  return run.ok
    ? reply({ status: "ok", result: run.data })
    : replyToError(run.error);
}
