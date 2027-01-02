"use client";

import { Info } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { FormField, SegmentedField } from "@/components/finance/editable-form";
import {
  Assumptions,
  GoalFields,
  KeptSelect,
  RATE_FIELDS,
} from "@/components/finance/simulation-fields";
import {
  RESULT_HEADING_ID,
  SimulationOutcome,
} from "@/components/finance/simulation-result";
import { Button } from "@/components/ui/button";
import type { SimulationResult } from "@/lib/api/generated";
import { fractionToPercent } from "@/lib/estimates";
import type { Locale } from "@/lib/format";
import {
  DEFAULT_RATES,
  GOAL_KINDS,
  hasGoal,
  HORIZONS,
  NO_GOAL,
  type SimulationField,
  type SimulationFormText,
} from "@/lib/simulation";
import { requestSimulation, type RunOutcome } from "@/lib/simulation-request";

const DEFAULT_HORIZON = "10";
const ALERT_ID = "simulation-alert";
const GOAL_FIELDS = [
  "amount",
  "target_date",
  "price_basis",
  "home_payment",
  "name",
];

/** The text the form starts with: ten years, the starting assumptions and nothing chosen. */
export function initialText(locale: Locale): Required<SimulationFormText> {
  return {
    horizon: DEFAULT_HORIZON,
    inflation: fractionToPercent(DEFAULT_RATES.inflation, locale),
    salary_growth: fractionToPercent(DEFAULT_RATES.salary_growth, locale),
    kind: "",
    amount: "",
    target_date: "",
    price_basis: "",
    home_payment: "",
    name: "",
  };
}

/** Everything the form shows. */
export type SimulationView = {
  text: Required<SimulationFormText>;
  /** The last run that was not successful. */
  failure: Exclude<
    RunOutcome,
    { status: "ok" } | { status: "signedOut" }
  > | null;
  /** The last successful run, with the text it was run with. */
  done: {
    text: Required<SimulationFormText>;
    result: SimulationResult;
  } | null;
  pending: boolean;
  ratesOpen: boolean;
};

type ViewProps = SimulationView & {
  locale: Locale;
  /** ISO date, which bounds the goal date. */
  today: string;
  privacy: boolean;
  onChange: (field: SimulationField, value: string) => void;
  onSubmit: () => void;
  onReset: () => void;
  onRatesToggle: (open: boolean) => void;
  /** What heads the form in its column: the page title and where the projection starts from. */
  children?: React.ReactNode;
};

// the fields on screen, to tell which rejections have somewhere to show
function shownFields(text: Required<SimulationFormText>): Set<string> {
  const goal = hasGoal(text.kind)
    ? ["amount", "target_date", "price_basis"]
    : [];
  if (text.kind === "home") goal.push("home_payment");
  if (text.kind === "other") goal.push("name");
  return new Set(["horizon", "kind", ...RATE_FIELDS, ...goal]);
}

// forgets the rejection of some fields; "form" is never one of them
function dropRejected(
  failure: SimulationView["failure"],
  fields: readonly string[],
): SimulationView["failure"] {
  if (failure?.status !== "invalid") return failure;
  return {
    status: "invalid",
    fields: failure.fields.filter((field) => !fields.includes(field)),
  };
}

/** The state after an edit. Another goal type also forgets the rejected fields of the goal. */
export function changeText(
  view: SimulationView,
  field: SimulationField,
  value: string,
): SimulationView {
  return {
    ...view,
    text: { ...view.text, [field]: value },
    failure:
      field === "kind" ? dropRejected(view.failure, GOAL_FIELDS) : view.failure,
  };
}

/** The form and its latest result, as a function of its state. */
export function SimulationFormView(props: ViewProps): React.JSX.Element {
  const { text, failure, done, pending, locale, privacy, onChange } = props;
  const t = useTranslations("simulation");
  const rejected = failure?.status === "invalid" ? failure.fields : [];
  const shown = shownFields(text);
  const invalid = new Set(rejected.filter((field) => shown.has(field)));
  const unshown = rejected.some((field) => !shown.has(field));
  const alert =
    failure?.status === "timeout" || failure?.status === "failed"
      ? t(failure.status)
      : unshown
        ? t("rejected")
        : null;
  const retry = failure?.status === "timeout" || failure?.status === "failed";
  // a hidden field is not sent, so it cannot make the result outdated
  // and choosing "no goal" sends the same as not having chosen
  const onScreen = (values: Required<SimulationFormText>): string =>
    JSON.stringify(
      Object.entries({
        ...values,
        kind: hasGoal(values.kind) ? values.kind : "",
      }).filter(([field]) => shown.has(field)),
    );
  const outdated = done !== null && onScreen(done.text) !== onScreen(text);
  const error = (field: SimulationField): string | undefined =>
    invalid.has(field) ? t(`errors.${field}`) : undefined;

  return (
    <div className="lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start">
      {/* the inputs: beside the result from `lg`, with their own scroll, and above it below that */}
      <div className="bg-sidebar **:data-[slot=input]:bg-background flex flex-col gap-5 border-b p-4 sm:p-6 lg:sticky lg:top-14 lg:h-[calc(100dvh-3.5rem)] lg:overflow-y-auto lg:border-r lg:border-b-0">
        {props.children}
        <form
          noValidate
          aria-label={t("formLabel")}
          onSubmit={(e) => {
            e.preventDefault();
            props.onSubmit();
          }}
        >
          <fieldset
            disabled={pending}
            aria-busy={pending}
            className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-1"
          >
            <FormField
              id="simulation-horizon"
              name="horizon"
              label={t("horizon")}
              error={error("horizon")}
            >
              {(control) => (
                <KeptSelect
                  {...control}
                  options={HORIZONS.map((years) => ({
                    value: String(years),
                    label: t("years", { years }),
                  }))}
                  value={text.horizon}
                  onChange={(value) => onChange("horizon", value)}
                />
              )}
            </FormField>
            {/* five cells need the room: a line of their own until `md`, and less padding */}
            <div className="sm:col-span-2 md:col-span-1 [&_label>span]:px-1">
              <SegmentedField
                id="simulation-kind"
                name="kind"
                label={t("kind.label")}
                options={[NO_GOAL, ...GOAL_KINDS].map((value) => ({
                  value,
                  label: t(`kind.options.${value}`),
                }))}
                value={text.kind}
                onChange={(value) => onChange("kind", value)}
                error={error("kind")}
              />
            </div>
            {hasGoal(text.kind) && (
              <div className="grid items-start gap-4 sm:col-span-2 sm:grid-cols-2 lg:col-span-1 lg:grid-cols-1">
                <GoalFields {...props} invalid={invalid} />
              </div>
            )}
            <div className="bg-background sm:col-span-2 lg:col-span-1">
              <Assumptions
                text={text}
                invalid={invalid}
                onChange={onChange}
                open={props.ratesOpen}
                onToggle={props.onRatesToggle}
                onReset={props.onReset}
              />
            </div>
            {alert && (
              <p
                id={ALERT_ID}
                role="alert"
                tabIndex={-1}
                className="text-destructive focus-ring bg-background border p-3 text-sm sm:col-span-2 lg:col-span-1"
              >
                {alert}
              </p>
            )}
            <div className="flex flex-col gap-2 sm:col-span-2 sm:flex-row-reverse sm:items-center sm:justify-between lg:col-span-1 lg:flex-col lg:items-stretch">
              <Button type="submit" className="h-11 text-[15px] sm:min-w-40">
                {t(pending ? "running" : retry ? "retry" : "run")}
              </Button>
              <p className="text-muted-foreground text-xs">
                {t("profileNote")}
              </p>
            </div>
          </fieldset>
        </form>
      </div>
      <div className="flex min-w-0 flex-col gap-6 px-4 py-4 sm:px-6 lg:max-w-[960px] lg:px-10 lg:py-8">
        {/* always mounted, so the change is announced */}
        <p
          role="status"
          className={pending ? "text-muted-foreground text-sm" : "sr-only"}
        >
          {pending ? t("wait") : ""}
        </p>
        {!done && !pending && (
          <p className="text-muted-foreground hidden text-sm lg:block">
            {t("empty")}
          </p>
        )}
        {done && (
          <div className="flex flex-col gap-4">
            <div role="status" className="empty:hidden">
              {outdated && (
                <p className="border-warning bg-warning-soft flex items-center gap-2 border p-3 text-sm">
                  <Info aria-hidden className="size-4 shrink-0" />
                  {t("outdated")}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="ml-auto"
                    disabled={pending}
                    onClick={props.onSubmit}
                  >
                    {t("runAgain")}
                  </Button>
                </p>
              )}
              {failure && <p className="text-sm">{t("previousRun")}</p>}
            </div>
            <SimulationOutcome
              result={done.result}
              run={done.text}
              locale={locale}
              hidden={privacy}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Configures, runs and resets a projection. Nothing typed here is stored: the state lives only in
 * this component.
 *
 * @param today - ISO date (UTC), which bounds the goal date.
 * @param privacy - Privacy mode: the goal's amount and name and the result are not shown.
 * @param children - The title and starting figures, which head the form's column.
 */
export function SimulationForm({
  locale,
  today,
  privacy,
  children,
}: {
  locale: Locale;
  today: string;
  privacy: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  const [view, setView] = useState<SimulationView>(() => ({
    text: initialText(locale),
    failure: null,
    done: null,
    pending: false,
    ratesOpen: false,
  }));
  const router = useRouter();
  const root = useRef<HTMLDivElement>(null);
  // set at once: a second click can arrive before the form is disabled
  const running = useRef(false);
  const mustFocus = useRef(false);

  // the disabled form drops the focus: give it back only if nothing else took it
  useEffect(() => {
    if (view.pending || !mustFocus.current) return;
    mustFocus.current = false;
    if (document.activeElement && document.activeElement !== document.body)
      return;
    const find = (selector: string) =>
      root.current?.querySelector<HTMLElement>(selector);
    (
      find("[aria-invalid=true], [data-invalid-field]") ??
      find(`#${ALERT_ID}`) ??
      find(`#${RESULT_HEADING_ID}`)
    )?.focus();
  });

  const run = async (): Promise<void> => {
    if (running.current) return;
    running.current = true;
    const text = view.text;
    setView((v) => ({ ...v, pending: true, failure: null }));
    const outcome = await requestSimulation(text);
    running.current = false;
    if (outcome.status === "signedOut") {
      router.push("/acceso");
      return;
    }
    mustFocus.current = true;
    const badRate =
      outcome.status === "invalid" &&
      RATE_FIELDS.some((field) => outcome.fields.includes(field));
    setView((v) => ({
      ...v,
      pending: false,
      ratesOpen: v.ratesOpen || badRate,
      ...(outcome.status === "ok"
        ? { done: { text, result: outcome.result } }
        : { failure: outcome }),
    }));
  };

  const reset = (): void => {
    const { inflation, salary_growth } = initialText(locale);
    setView((v) => ({
      ...v,
      text: { ...v.text, inflation, salary_growth },
      failure: dropRejected(v.failure, RATE_FIELDS),
    }));
  };

  return (
    <div ref={root}>
      <SimulationFormView
        {...view}
        locale={locale}
        today={today}
        privacy={privacy}
        onChange={(field, value) => setView((v) => changeText(v, field, value))}
        onSubmit={() => void run()}
        onReset={reset}
        onRatesToggle={(ratesOpen) => setView((v) => ({ ...v, ratesOpen }))}
      >
        {children}
      </SimulationFormView>
    </div>
  );
}
