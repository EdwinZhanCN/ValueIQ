import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Download,
  FileText,
} from "lucide-react";
import type { ResultOutput } from "../../../shared/output";
import {
  DEFAULT_LAYOUT,
  MAX_REPORT_COVER_FIELD_LENGTH,
  REPORT_COVER_FIELDS,
  REPORT_PRESETS,
  createReportLayout,
  parseReportCover,
  printableReportSections,
  type ChartId,
  type ReportCover,
  type ReportLayout,
  type ReportLayoutV2,
  type ReportPresetId,
} from "../../../shared/report-layout";
import {
  confidenceSummary,
  inputLabel,
  isSpecified,
  paybackHeadline,
  plainLanguage,
} from "../../lib/output-presentation";
import { inputStepHref } from "../../lib/run-ui";
import { cn } from "../../lib/utils";
import {
  REPORT_CHARTS,
  REPORT_SECTIONS,
  REQUIRED_REPORT_SECTIONS,
  choicesKey,
  choicesFromLayout,
  useReportChoices,
  type SectionId,
} from "./report-choices";
import {
  ChartById,
  Narrative,
  OutputContext,
  RunBadge,
  TierCounts,
  type OutputNavigation,
} from "./result-views";
import { labels, money, percent } from "./samples";
import "./output.css";

type SavedReport = {
  id: string;
  createdAt: string;
  preset: ReportPresetId;
  layout: ReportLayout;
  sections: number;
  charts: number;
};

/** One line per section: what it holds, so a reader can decide to keep or drop it. */
const SECTION_BLURB: Record<SectionId, string> = {
  summary: "Headline NPV, both ROI measures and payback.",
  results: "Benefits by driver, with the math behind each number.",
  charts: "The charts you pick below.",
  scenarios: "Conservative, expected and optimistic cases, and sensitivity.",
  assumptions: "Every input you entered, with its source and evidence level.",
  unquantified: "Benefits and goals the result does not count, and why.",
  risks: "Risks of doing nothing versus going ahead.",
  measurement: "How to check, after launch, that the benefit shows up.",
  audit: "Run details and the checks the engine passed (for reviewers).",
};

/** One-click starting points; the ticks below can still be changed by hand. */
const PRESET_DETAILS = {
  standard: {
    label: "Standard report",
    description: "All sections and three standard charts.",
  },
  executive: {
    label: "Executive",
    description: "Decision summary, results, risks and measurement plan.",
  },
  financial: {
    label: "Financial review",
    description: "Results, financial scenarios and assumptions.",
  },
} satisfies Record<
  keyof typeof REPORT_PRESETS,
  { label: string; description: string }
>;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const sectionLabel = (id: SectionId) =>
  REPORT_SECTIONS.find((section) => section.id === id)!.label;

const isRequired = (id: SectionId) =>
  REQUIRED_REPORT_SECTIONS.some((section) => section === id);

const reportDate = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;

const presetLabel = (preset: ReportPresetId) =>
  preset === "custom" ? "Custom report" : PRESET_DETAILS[preset].label;

/** One numbered section, titled as in the PDF. */
function Section({
  id,
  number,
  layer,
  children,
}: {
  id: SectionId;
  number: number;
  layer?: string;
  children: ReactNode;
}) {
  const title = REPORT_SECTIONS.find((section) => section.id === id)!.pdfTitle;
  return (
    <>
      {layer && (
        <p className="border-b pb-2 text-xs font-semibold tracking-[0.16em] text-primary uppercase">
          {layer}
        </p>
      )}
      <section
        id={`report-${id}`}
        className="flex scroll-mt-6 flex-col gap-3"
        aria-labelledby={`report-${id}-title`}
      >
        <h3 id={`report-${id}-title`} className="text-[17px]">
          <span className="mr-2 text-muted-foreground tabular-nums">
            {String(number).padStart(2, "0")}
          </span>
          {title}
        </h3>
        {children}
      </section>
    </>
  );
}

const reportLayer = (id: SectionId) =>
  id === "summary"
    ? "Decision summary"
    : id === "audit"
      ? "Appendix"
      : "Report details";

function detailsToConfirm(output: ResultOutput) {
  const fields = [
    ["metric", "metric"],
    ["baseline", "baseline"],
    ["baseline_source", "baseline source"],
    ["owner", "owner"],
    ["frequency", "review frequency"],
  ] as const;
  const details = Object.entries(output.result.measurement_plan).flatMap(
    ([key, plan]) => {
      const missing = fields
        .filter(([field]) => !isSpecified(plan[field]))
        .map(([, label]) => label);
      return missing.length
        ? [`${labels[key] ?? key}: ${missing.join(", ")}`]
        : [];
    },
  );
  for (const driver of output.result.drivers)
    if (!isSpecified(driver.measured_by))
      details.push(`${driver.label}: measurement method`);
  return details;
}

function Headline({ output }: { output: ResultOutput }) {
  const { headline } = output.result;
  const { currency, discount_rate_pct } = output.meta;
  const reason = (field: string) =>
    headline.null_reasons[field] ?? "Not available";
  const rows: [string, string, string][] = [
    [
      `NPV at ${percent(discount_rate_pct)}`,
      money(
        headline.npv.capacity_inclusive,
        currency,
        reason("npv.capacity_inclusive"),
      ),
      money(headline.npv.hard, currency, reason("npv.hard")),
    ],
    [
      "ROI · undiscounted",
      percent(
        headline.roi.undiscounted.capacity_inclusive,
        reason("roi.undiscounted.capacity_inclusive"),
      ),
      percent(headline.roi.undiscounted.hard, reason("roi.undiscounted.hard")),
    ],
    [
      "ROI · NPV / PV of costs",
      percent(
        headline.roi.pv.capacity_inclusive,
        reason("roi.pv.capacity_inclusive"),
      ),
      percent(headline.roi.pv.hard, reason("roi.pv.hard")),
    ],
    [
      "Payback",
      paybackHeadline(headline.payback.capacity_inclusive.text),
      paybackHeadline(headline.payback.hard.text),
    ],
  ];
  return (
    <div className="output-table-wrap rounded-xl border">
      <table className="min-w-[28rem]">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Measure</span>
            </th>
            <th scope="col" className="text-right">
              Capacity-inclusive
            </th>
            <th scope="col" className="text-right">
              Hard financial
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, capacity, hard]) => (
            <tr key={label}>
              <th scope="row" className="text-left font-medium">
                {label}
              </th>
              <td className="text-right font-semibold tabular-nums">
                {capacity}
              </td>
              <td className="text-right tabular-nums">{hard}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="output-caption px-4 py-2">
        Benefits PV {money(headline.benefits_pv, currency)} · costs PV{" "}
        {money(headline.costs_pv, currency)}
      </p>
    </div>
  );
}

/** Results in the PDF: benefits by driver, costs, and the yearly flows. */
function Results({ output }: { output: ResultOutput }) {
  const { drivers, costs, cash_flows } = output.result;
  const { currency } = output.meta;
  return (
    <>
      <h4 className="text-sm font-medium">Benefits by driver</h4>
      <div className="output-table-wrap rounded-xl border">
        <table className="min-w-[28rem]">
          <thead>
            <tr>
              <th>Driver</th>
              <th className="text-right">Evidence discount</th>
              <th className="text-right">Total</th>
              <th className="text-right">PV</th>
            </tr>
          </thead>
          <tbody>
            {drivers.map((driver) => (
              <tr
                key={driver.id}
                className={cn(!driver.included && "text-muted-foreground")}
              >
                <td>
                  {driver.label}
                  {!driver.included && <small>excluded</small>}
                </td>
                <td className="text-right tabular-nums">
                  {percent(driver.haircut_pct)}
                </td>
                <td className="text-right tabular-nums">
                  {money(driver.total, currency)}
                </td>
                <td className="text-right tabular-nums">
                  {money(driver.pv, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h4 className="text-sm font-medium">Costs and uplift</h4>
      <p className="output-muted">
        {costs.lines.length} cost line{costs.lines.length === 1 ? "" : "s"} · PV{" "}
        {money(costs.total_pv, currency)} · delay {costs.delay_months} months
      </p>
      <h4 className="text-sm font-medium">Financial summary</h4>
      <div className="output-table-wrap rounded-xl border">
        <table className="min-w-[28rem]">
          <thead>
            <tr>
              <th>Period</th>
              <th className="text-right">Hard</th>
              <th className="text-right">Capacity</th>
              <th className="text-right">Cost</th>
              <th className="text-right">Cumulative</th>
            </tr>
          </thead>
          <tbody>
            {cash_flows.map((row) => (
              <tr key={row.year}>
                <td>{row.year === 0 ? "Time zero" : `Year ${row.year}`}</td>
                <td className="text-right tabular-nums">
                  {money(row.benefits_hard, currency)}
                </td>
                <td className="text-right tabular-nums">
                  {money(row.benefits_capacity, currency)}
                </td>
                <td className="text-right tabular-nums">
                  {money(row.costs, currency)}
                </td>
                <td className="text-right tabular-nums">
                  {money(row.cumulative, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function DiscountTable({ output }: { output: ResultOutput }) {
  const { sensitivity } = output.result;
  const { currency } = output.meta;
  return (
    <div className="output-table-wrap rounded-xl border">
      <table className="min-w-[24rem]">
        <thead>
          <tr>
            <th>{sensitivity.x_labels.discount_rate}</th>
            <th className="text-right">NPV hard</th>
            <th className="text-right">NPV capacity-inclusive</th>
          </tr>
        </thead>
        <tbody>
          {sensitivity.discount_rate.map((point) => (
            <tr key={point.x}>
              <td className="tabular-nums">{point.x}</td>
              <td className="text-right tabular-nums">
                {money(point.npv_hard, currency)}
              </td>
              <td className="text-right tabular-nums">
                {money(point.npv_capacity_inclusive, currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Scenarios({ output }: { output: ResultOutput }) {
  const { currency } = output.meta;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(11rem,100%),1fr))] gap-3">
      {Object.entries(output.result.scenarios).map(([name, scenario]) => (
        <div
          key={name}
          title={plainLanguage(scenario.what_moved)}
          className={cn(
            "flex flex-col gap-0.5 rounded-xl border p-4",
            name === output.meta.scenario && "border-2 border-primary",
          )}
        >
          <span className="text-sm text-muted-foreground capitalize">
            {name}
            {name === output.meta.scenario ? " · headline" : ""}
          </span>
          <span className="text-xl font-semibold tabular-nums">
            {money(scenario.npv_capacity_inclusive, currency)}
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">
            hard {money(scenario.npv_hard, currency)}
          </span>
        </div>
      ))}
    </div>
  );
}

function Assumptions({ output }: { output: ResultOutput }) {
  const { drivers, proxies_used } = output.result;
  return (
    <ul className="flex flex-col divide-y rounded-xl border text-sm">
      {drivers.map((driver) => {
        const gross = driver.steps.find((step) => step.name === "gross");
        return (
          <li
            key={driver.id}
            className="flex flex-wrap justify-between gap-2 px-4 py-3"
          >
            <span className="min-w-0">
              <strong className="font-medium">{driver.label}</strong>
              {gross && (
                <span className="block text-muted-foreground">
                  {plainLanguage(gross.formula)}
                </span>
              )}
            </span>
            <TierCounts counts={driver.tier_counts} />
          </li>
        );
      })}
      {proxies_used.map((proxy) => (
        <li
          key={proxy.input_id}
          className="flex flex-wrap justify-between gap-2 px-4 py-3"
        >
          <span className="min-w-0">
            <strong className="font-medium">
              {inputLabel(proxy.input_id)} = {proxy.value}
            </strong>
            <span className="block text-muted-foreground">{proxy.source}</span>
          </span>
          <span className="text-muted-foreground">
            Evidence level: {proxy.tier}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Preview({
  output,
  project,
  sections,
  charts,
  cover,
}: {
  output: ResultOutput;
  project: { name: string };
  sections: SectionId[];
  charts: ChartId[];
  cover?: ReportCover;
}) {
  const { result, meta } = output;
  const confirm = detailsToConfirm(output);
  const render = (id: SectionId, index: number) => {
    const number = index + 1;
    const layer =
      index === 0 || reportLayer(sections[index - 1]!) !== reportLayer(id)
        ? reportLayer(id)
        : undefined;
    switch (id) {
      case "summary":
        return (
          <Section key={id} id={id} number={number} layer={layer}>
            <p className="w-fit rounded-full bg-primary/10 px-3 py-1 text-sm font-medium text-primary">
              {confidenceSummary(
                result.confidence.project.confidence,
                meta.tier_counts,
              )}
            </p>
            <Headline output={output} />
            <div className="rounded-xl bg-primary/10 p-4">
              <Narrative value={result.narrative.summary} />
            </div>
            <p className="output-caption">
              Capacity value, expected avoided loss and incremental profit from
              new clients are not documented cash reductions.
            </p>
          </Section>
        );
      case "results":
        return (
          <Section key={id} id={id} number={number} layer={layer}>
            <Results output={output} />
          </Section>
        );
      case "charts":
        return (
          <Section key={id} id={id} number={number} layer={layer}>
            {charts.map((chart) => (
              <ChartById key={chart} id={chart} output={output} />
            ))}
          </Section>
        );
      case "scenarios":
        return (
          <Section key={id} id={id} number={number} layer={layer}>
            <Scenarios output={output} />
            <DiscountTable output={output} />
          </Section>
        );
      case "assumptions":
        return (
          <Section key={id} id={id} number={number} layer={layer}>
            <Assumptions output={output} />
          </Section>
        );
      case "unquantified":
        return (
          <Section key={id} id={id} number={number} layer={layer}>
            <div className="flex flex-wrap gap-2">
              {result.unquantified.map((item) => (
                <span
                  key={item.target}
                  title={item.reason}
                  className="rounded-full border px-3 py-1 text-sm"
                >
                  {labels[item.target] ?? item.target}
                </span>
              ))}
            </div>
            {result.flexibility.map((value) => (
              <p className="output-muted" key={value}>
                {value}
              </p>
            ))}
          </Section>
        );
      case "risks":
        return (
          <Section key={id} id={id} number={number} layer={layer}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <h4 className="text-sm font-medium">Doing nothing</h4>
                <ul className="output-list">
                  {result.doing_nothing_risks.map((risk) => (
                    <li key={risk}>{plainLanguage(risk)}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h4 className="text-sm font-medium">Proceeding</h4>
                <ul className="output-list">
                  {result.proceeding_risks.map((risk) => (
                    <li key={risk}>{plainLanguage(risk)}</li>
                  ))}
                </ul>
              </div>
            </div>
          </Section>
        );
      case "measurement":
        return (
          <Section key={id} id={id} number={number} layer={layer}>
            <div className="output-table-wrap rounded-xl border">
              <table className="min-w-[28rem]">
                <thead>
                  <tr>
                    <th>Driver / metric</th>
                    <th>Baseline</th>
                    <th>Owner · frequency</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(result.measurement_plan).map(
                    ([key, plan]) => (
                      <tr key={key}>
                        <td>
                          <strong>{labels[key] ?? key}</strong>
                          {isSpecified(plan.metric) && (
                            <small>{plan.metric}</small>
                          )}
                        </td>
                        <td>
                          {isSpecified(plan.baseline) ? plan.baseline : "—"}
                          {isSpecified(plan.baseline_source) && (
                            <small>{plan.baseline_source}</small>
                          )}
                        </td>
                        <td>
                          {isSpecified(plan.owner) ? plan.owner : "—"}
                          {isSpecified(plan.frequency) && (
                            <small>{plan.frequency}</small>
                          )}
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          </Section>
        );
      case "audit": {
        const passed = result.confidence.integrity.checks.filter(
          (check) => check.passed,
        ).length;
        return (
          <Section key={id} id={id} number={number} layer={layer}>
            <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 text-sm">
              {[
                [
                  "Mode",
                  meta.mode === "stub" ? "STUB (sample data)" : meta.mode,
                ],
                [
                  "Versions",
                  `contract ${meta.contract_version} · formula ${meta.formula_version} · settings ${meta.settings_version}`,
                ],
                ["Assessment run", reportDate(meta.generated_at)],
                [
                  "Integrity",
                  `${passed} / ${result.confidence.integrity.checks.length} checks passed`,
                ],
              ].map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 break-words">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="rounded-xl border bg-muted/40 p-4 text-sm">
              <h4 className="font-medium">Details to confirm</h4>
              {confirm.length ? (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
                  {confirm.map((detail) => (
                    <li key={detail}>{detail}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-muted-foreground">
                  No missing measurement details were recorded for this run.
                </p>
              )}
            </div>
          </Section>
        );
      }
    }
  };
  return (
    <article
      aria-label="Report preview"
      className="flex min-w-0 flex-[4_1_32rem] flex-col gap-7 rounded-2xl border bg-card p-5 sm:p-8"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1 wrap-anywhere">
          <h2 className="text-[22px]">{cover?.title ?? project.name}</h2>
          {cover?.title && (
            <p className="output-muted">Project · {project.name}</p>
          )}
          {REPORT_COVER_FIELDS.filter(
            ({ id }) => id !== "title" && cover?.[id],
          ).map(({ id, label }) => (
            <p key={id} className="text-sm">
              <span className="font-medium">{label}</span>
              {" · "}
              {cover?.[id]}
            </p>
          ))}
          <p className="output-muted">
            {meta.label} · {meta.currency} · {percent(meta.discount_rate_pct)}{" "}
            discount rate
          </p>
        </div>
        <RunBadge meta={meta} />
      </header>
      {sections.map(render)}
    </article>
  );
}

function GenerateReport({
  action,
  layout,
  pending,
  busy,
  onGenerate,
  custom = false,
  updateCopy = false,
}: {
  action: string;
  layout: ReportLayoutV2;
  pending: boolean;
  busy: boolean;
  onGenerate: () => void;
  custom?: boolean;
  updateCopy?: boolean;
}) {
  return (
    <form method="post" action={action} onSubmit={onGenerate}>
      <input type="hidden" name="version" value={layout.version} />
      <input type="hidden" name="preset" value={layout.preset} />
      {REPORT_COVER_FIELDS.filter(({ id }) => layout.cover?.[id]).map(
        ({ id }) => (
          <input key={id} type="hidden" name={id} value={layout.cover?.[id]} />
        ),
      )}
      {layout.preset === "custom" && (
        <>
          <input
            type="hidden"
            name="sections"
            value={JSON.stringify(layout.sections)}
          />
          <input
            type="hidden"
            name="charts"
            value={JSON.stringify(layout.charts)}
          />
        </>
      )}
      <button
        type="submit"
        disabled={busy}
        className={cn(
          "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium disabled:opacity-60 sm:w-auto",
          custom || updateCopy
            ? "border bg-background hover:bg-muted"
            : "bg-primary text-primary-foreground hover:bg-primary/85",
        )}
      >
        <FileText size={16} aria-hidden="true" />
        {pending
          ? "Generating…"
          : custom
            ? "Generate customized PDF"
            : updateCopy
              ? "Generate updated copy"
              : "Generate standard PDF"}
      </button>
    </form>
  );
}

function ReportDownload({
  report,
  action,
  primary = false,
}: {
  report: SavedReport;
  action: string;
  primary?: boolean;
}) {
  return (
    <a
      href={`${action}/${report.id}`}
      aria-label={`Download ${presetLabel(report.preset)} PDF saved ${reportDate(report.createdAt)}`}
      className={cn(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium",
        primary
          ? "bg-primary text-primary-foreground hover:bg-primary/85"
          : "border text-primary hover:bg-muted",
      )}
    >
      <Download size={15} aria-hidden="true" />
      {primary ? "Download standard PDF" : "Download PDF"}
    </a>
  );
}

function SavedPdf({
  report,
  action,
  sourceDate,
  reviewHref,
  showDownload = true,
}: {
  report: SavedReport;
  action: string;
  sourceDate: string;
  reviewHref: string;
  showDownload?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 space-y-0.5 text-sm">
        <p className="font-medium">{presetLabel(report.preset)}</p>
        <p className="text-muted-foreground">
          Saved{" "}
          <time dateTime={report.createdAt}>
            {reportDate(report.createdAt)}
          </time>
          <span data-testid="report-counts">
            {` · ${plural(report.sections, "section")}, ${plural(report.charts, "chart")}`}
          </span>
        </p>
        <Link
          to={reviewHref}
          className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          Assessment run ·{" "}
          <time dateTime={sourceDate}>{reportDate(sourceDate)}</time>
        </Link>
      </div>
      {showDownload && <ReportDownload report={report} action={action} />}
    </div>
  );
}

/** The standard PDF and optional custom layout for one pinned assessment. */
export function ReportBuilder({
  output,
  project,
  reports,
  savedReport,
}: {
  output: ResultOutput;
  project: { id: string; name: string };
  reports: SavedReport[];
  savedReport: string | null;
}) {
  const runId = output.meta.run_id;
  const base = `/projects/${project.id}`;
  const action = `${base}/runs/${runId}/reports`;
  const navigation: OutputNavigation = {
    embedded: true,
    resultLink: (tab = "numbers", reference) =>
      `${base}/results?${new URLSearchParams({ run: runId, tab })}${reference ? `#${encodeURIComponent(reference)}` : ""}`,
    intakeLink: (input) => inputStepHref(project.id, input),
  };
  const reviewHref = navigation.resultLink();
  const [latest, ...previous] = reports;
  const { choices, update, toggleChart, reset } = useReportChoices(
    choicesKey(project.id, runId),
    latest,
  );
  const [coverDraft, setCoverDraft] = useState<ReportCover>(() =>
    latest?.layout.version === 2 ? (latest.layout.cover ?? {}) : {},
  );
  const [customizing, setCustomizing] = useState(false);
  const [pending, setPending] = useState<"standard" | "custom" | null>(null);
  const [moveStatus, setMoveStatus] = useState("");
  const moveFocus = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) setPending(null);
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);
  useEffect(() => {
    moveFocus.current?.focus();
    moveFocus.current = null;
  }, [choices.sections]);

  const cover = parseReportCover(coverDraft);
  const layout = createReportLayout(
    choices.sections
      .filter((section) => section.on)
      .map((section) => section.id),
    choices.charts,
    cover.ok ? cover.cover : undefined,
  );
  const sections = printableReportSections(layout);
  const preview = customizing ? layout : DEFAULT_LAYOUT;
  const fresh = reports.find((report) => report.id === savedReport);
  const standardPdf =
    latest?.preset === "standard" &&
    (latest.layout.version === 1 || !latest.layout.cover)
      ? latest
      : null;

  const move = (id: SectionId, by: -1 | 1, button: HTMLButtonElement) => {
    const position = sections.indexOf(id);
    const target = sections[position + by];
    if (position < 0 || !target) return;
    moveFocus.current = button;
    setMoveStatus(
      `${sectionLabel(id)} moved to position ${position + by + 1} of ${sections.length}.`,
    );
    update((current) => {
      const reordered = [...current.sections];
      const from = reordered.findIndex((section) => section.id === id);
      const to = reordered.findIndex((section) => section.id === target);
      [reordered[from], reordered[to]] = [reordered[to]!, reordered[from]!];
      return { ...current, sections: reordered };
    });
  };
  const toggleSection = (id: SectionId) => {
    if (isRequired(id)) return;
    update((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.id === id ? { ...section, on: !section.on } : section,
      ),
    }));
  };

  return (
    <OutputContext.Provider value={navigation}>
      <div className="output-root output-embedded">
        <section
          className="space-y-4 rounded-2xl border bg-card p-5 sm:p-6"
          aria-labelledby="standard-report"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="standard-report">Standard report</h2>
                {output.meta.mode === "stub" && <RunBadge meta={output.meta} />}
              </div>
              <p className="text-sm text-muted-foreground">
                All {DEFAULT_LAYOUT.sections.length} sections and{" "}
                {DEFAULT_LAYOUT.charts.length} standard charts, including the
                audit appendix.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {standardPdf && (
                <ReportDownload report={standardPdf} action={action} primary />
              )}
              <GenerateReport
                action={action}
                layout={DEFAULT_LAYOUT}
                pending={pending === "standard"}
                busy={pending !== null}
                onGenerate={() => setPending("standard")}
                updateCopy={standardPdf !== null}
              />
            </div>
          </div>
          <p
            role="status"
            className={cn(
              "text-sm font-medium text-primary",
              !pending && !fresh && "sr-only",
            )}
          >
            {pending
              ? "Generating PDF…"
              : fresh
                ? `${presetLabel(fresh.preset)} PDF saved.`
                : ""}
          </p>
          {latest && (
            <div className="border-t pt-4">
              <SavedPdf
                report={latest}
                action={action}
                sourceDate={output.meta.generated_at}
                reviewHref={reviewHref}
                showDownload={standardPdf === null}
              />
            </div>
          )}
        </section>

        <details
          className="group rounded-2xl border bg-card"
          onToggle={(event) => setCustomizing(event.currentTarget.open)}
        >
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-5 py-4 font-semibold [&::-webkit-details-marker]:hidden">
            Customize report
            <ChevronDown
              size={17}
              aria-hidden="true"
              className="shrink-0 text-muted-foreground group-open:rotate-180"
            />
          </summary>
          <div
            className="flex flex-col gap-4 border-t p-4 sm:p-5"
            data-testid="report-choices"
          >
            <div
              className="grid gap-2 sm:grid-cols-3"
              role="group"
              aria-label="Report presets"
            >
              {(
                Object.keys(REPORT_PRESETS) as (keyof typeof REPORT_PRESETS)[]
              ).map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={layout.preset === id}
                  onClick={() => {
                    setMoveStatus("");
                    update(() => choicesFromLayout(REPORT_PRESETS[id]));
                  }}
                  className="flex min-w-0 flex-col gap-1 rounded-xl border p-3 text-left text-sm hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary/10"
                >
                  <span className="font-medium">
                    {PRESET_DETAILS[id].label}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {PRESET_DETAILS[id].description}
                  </span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p
                data-testid="report-summary"
                aria-live="polite"
                className="text-sm font-medium"
              >
                {plural(sections.length, "section")} ·{" "}
                {plural(layout.charts.length, "chart")} · audit appendix
                included
              </p>
              <button
                type="button"
                className="min-h-10 rounded-lg px-2 text-sm text-primary hover:underline"
                onClick={() => {
                  setMoveStatus("");
                  reset();
                  setCoverDraft({});
                }}
              >
                Reset to standard report
              </button>
            </div>
            <fieldset className="space-y-2 rounded-xl border p-3 sm:p-4">
              <legend className="px-1 text-sm font-medium">
                Cover details (optional)
              </legend>
              <p
                id="report-cover-help"
                className="text-xs text-muted-foreground"
              >
                Use up to {MAX_REPORT_COVER_FIELD_LENGTH} characters per field.
                A blank title uses the project name.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {REPORT_COVER_FIELDS.map(({ id, label }) => {
                  const error =
                    !cover.ok && cover.field === id ? cover.error : undefined;
                  return (
                    <label
                      key={id}
                      className={cn(
                        "flex min-w-0 flex-col gap-1 text-sm",
                        id === "title" && "sm:col-span-2",
                      )}
                    >
                      {label}
                      <input
                        id={`report-cover-${id}`}
                        type="text"
                        value={coverDraft[id] ?? ""}
                        onChange={(event) => {
                          const value = event.currentTarget.value;
                          setCoverDraft((draft) => ({ ...draft, [id]: value }));
                        }}
                        aria-invalid={error ? true : undefined}
                        aria-describedby={
                          error
                            ? `report-cover-${id}-error`
                            : "report-cover-help"
                        }
                        className="min-h-10 rounded-lg border bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring aria-invalid:border-destructive"
                      />
                      {error && (
                        <span
                          role="alert"
                          id={`report-cover-${id}-error`}
                          className="text-xs text-destructive"
                        >
                          {error}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                Choose sections and charts, then use the arrows to set the PDF
                order.
              </p>
              <p role="status" className="sr-only">
                {moveStatus}
              </p>
              <nav aria-label="Report outline" className="space-y-2">
                {choices.sections.map((section) => {
                  const { id, on } = section;
                  const label = sectionLabel(id);
                  const position = sections.indexOf(id);
                  const inPdf = position !== -1;
                  return (
                    <div key={id} className="rounded-lg border">
                      <div className="flex min-h-11 items-center gap-2 p-2 sm:gap-3">
                        <input
                          type="checkbox"
                          checked={on}
                          disabled={isRequired(id)}
                          aria-label={`Include ${label}`}
                          className="size-5 shrink-0 accent-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                          onChange={() => toggleSection(id)}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                            {inPdf ? (
                              <a
                                href={`#report-${id}`}
                                className="font-medium hover:underline"
                              >
                                {label}
                              </a>
                            ) : (
                              <span className="font-medium text-muted-foreground">
                                {label}
                              </span>
                            )}
                            <span className="text-xs text-muted-foreground">
                              {isRequired(id)
                                ? "Required"
                                : inPdf
                                  ? "In the PDF"
                                  : "Left out"}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {SECTION_BLURB[id]}
                          </p>
                        </div>
                        {inPdf &&
                          ([-1, 1] as const).map((by) => {
                            const direction = by === -1 ? "up" : "down";
                            const Icon = by === -1 ? ArrowUp : ArrowDown;
                            return (
                              <button
                                key={direction}
                                type="button"
                                aria-label={`Move ${label} ${direction}`}
                                aria-disabled={!sections[position + by]}
                                onClick={(event) =>
                                  move(id, by, event.currentTarget)
                                }
                                className="flex size-9 shrink-0 items-center justify-center rounded-md border text-muted-foreground hover:bg-muted aria-disabled:opacity-40"
                              >
                                <Icon size={16} aria-hidden="true" />
                              </button>
                            );
                          })}
                      </div>
                      {id === "charts" && on && (
                        <fieldset className="mx-3 mb-3 grid gap-1 rounded-lg bg-muted/45 p-2 text-sm sm:grid-cols-2">
                          <legend className="sr-only">Charts to include</legend>
                          {REPORT_CHARTS.map((chart) => (
                            <label
                              key={chart.id}
                              className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 hover:bg-muted"
                            >
                              <input
                                type="checkbox"
                                checked={choices.charts.includes(chart.id)}
                                onChange={() => toggleChart(chart.id)}
                                className="size-4 shrink-0 accent-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                              />
                              {chart.label}
                            </label>
                          ))}
                          {!inPdf && (
                            <p className="px-2 text-xs text-muted-foreground sm:col-span-2">
                              Select a chart to include the Charts section.
                            </p>
                          )}
                        </fieldset>
                      )}
                    </div>
                  );
                })}
              </nav>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <GenerateReport
                action={action}
                layout={layout}
                busy={pending !== null || !cover.ok}
                pending={pending === "custom"}
                onGenerate={() => setPending("custom")}
                custom
              />
              <a
                href="#report-preview"
                className="rounded-sm text-sm text-primary hover:underline"
              >
                See preview
              </a>
            </div>
          </div>
        </details>

        {previous.length > 0 && (
          <details className="group rounded-2xl border bg-card">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-5 py-4 font-semibold [&::-webkit-details-marker]:hidden">
              {`Previous reports (${previous.length})`}
              <ChevronDown
                size={17}
                aria-hidden="true"
                className="shrink-0 text-muted-foreground group-open:rotate-180"
              />
            </summary>
            <ul className="divide-y border-t px-5">
              {previous.map((report) => (
                <li key={report.id} className="py-4">
                  <SavedPdf
                    report={report}
                    action={action}
                    sourceDate={output.meta.generated_at}
                    reviewHref={reviewHref}
                  />
                </li>
              ))}
            </ul>
          </details>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="report-preview" className="scroll-mt-6">
            {customizing
              ? "Customized report preview"
              : "Standard report preview"}
          </h2>
          <Link
            to={reviewHref}
            className="rounded-sm text-sm text-primary hover:underline"
          >
            ← Back to Review
          </Link>
        </div>
        <Preview
          output={output}
          project={project}
          sections={printableReportSections(preview)}
          charts={preview.charts}
          cover={preview.cover}
        />
      </div>
    </OutputContext.Provider>
  );
}
