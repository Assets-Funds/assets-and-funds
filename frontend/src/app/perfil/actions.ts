"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { getApiClient, type ApiClient } from "@/lib/api/client";
import { attempt } from "@/lib/api/errors";
import { zProfileValue } from "@/lib/api/generated/zod.gen";
import {
  parsePersonalForm,
  parseValueForm,
  zPersonalText,
  zValueText,
  type PersonalField,
  type PersonalFormText,
  type ValueField,
  type ValueFormText,
} from "@/lib/estimates";
import type { Locale } from "@/lib/format";

/** `form` marks an error that no field can fix. */
export type ActionResult<Field> =
  | { status: "ok" }
  | { status: "invalid"; fields: (Field | "form")[] }
  | { status: "failed" };

const PERSONAL_FIELDS = [
  "age",
  "age_as_of",
  "community",
  "province",
  "city",
  "deduction_rate",
] as const satisfies readonly PersonalField[];
const VALUE_FIELDS = [
  "kind",
  "amount",
  "frequency",
  "basis",
  "treatment",
  "remaining_principal",
  "principal_as_of",
  "interest_rate",
  "end_date",
] as const satisfies readonly ValueField[];

const invalidForm = {
  status: "invalid",
  fields: ["form" as const],
} satisfies ActionResult<never>;

const activeLocale = async (): Promise<Locale> =>
  (await getLocale()) === "en-GB" ? "en-GB" : "es-ES";

const todayUtc = (): string => new Date().toISOString().slice(0, 10);

/** Runs a write and turns its outcome into what a form shows. Never logs the input. */
async function write<Field extends string>(
  call: Promise<unknown>,
  known: readonly Field[],
): Promise<ActionResult<Field>> {
  const result = await attempt(call);
  if (result.ok) {
    revalidatePath("/perfil");
    return { status: "ok" };
  }
  const { info } = result.error;
  if (info.kind !== "problem" || info.status !== 422)
    return { status: "failed" };
  const names = (info.detail ?? "").split(",").map((name) => name.trim());
  const fields = names.map((name) => known.find((f) => f === name) ?? "form");
  return { status: "invalid", fields: [...new Set(fields)] };
}

/** The stored profile, or `null` when it cannot be read. */
async function readProfile(client: ApiClient) {
  const result = await attempt(client.getProfile());
  return result.ok ? result.data : null;
}

/** Replaces the personal data with the form's. */
export async function savePersonal(
  text: PersonalFormText,
): Promise<ActionResult<PersonalField>> {
  const form = zPersonalText.safeParse(text);
  if (!form.success) return invalidForm;
  const client = await getApiClient();
  const profile = await readProfile(client);
  if (!profile) return { status: "failed" };
  const parsed = parsePersonalForm(
    form.data,
    await activeLocale(),
    profile.personal,
    todayUtc(),
  );
  if (!parsed.ok) return { status: "invalid", fields: parsed.fields };
  return write(client.putProfilePersonal(parsed.input), PERSONAL_FIELDS);
}

/** Sets the manual value of an income or expense. */
export async function saveValue(
  key: string,
  text: ValueFormText,
): Promise<ActionResult<ValueField>> {
  const form = zValueText.safeParse(text);
  if (!form.success || !zProfileValue.shape.key.safeParse(key).success)
    return invalidForm;
  const client = await getApiClient();
  const profile = await readProfile(client);
  if (!profile) return { status: "failed" };
  const row = profile.values.find((v) => v.key === key);
  const current = row?.override ?? row?.suggestion;
  const parsed = parseValueForm(
    form.data,
    await activeLocale(),
    // an expense never stored (a candidate) keeps its detected label and is in EUR
    { label: current?.label, currency: current?.currency ?? "EUR" },
    todayUtc(),
  );
  if (!parsed.ok) return { status: "invalid", fields: parsed.fields };
  return write(client.putProfileValue(key, parsed.input), VALUE_FIELDS);
}

/** Removes the manual value, which brings the suggestion back. */
export async function restoreValue(key: string): Promise<ActionResult<never>> {
  if (!zProfileValue.shape.key.safeParse(key).success) return invalidForm;
  const client = await getApiClient();
  return write<never>(client.deleteProfileValue(key), []);
}
