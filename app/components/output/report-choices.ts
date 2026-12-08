import { useCallback, useEffect, useState } from "react";

/**
 * What the user picked for the report: which fixed charts go in, and which
 * sections, in what order. Kept per browser (localStorage) for the pinned run;
 * it is a viewing preference, not assessment data.
 */
export {
  DEFAULT_LAYOUT,
  REPORT_CHARTS,
  REPORT_SECTIONS,
  REQUIRED_REPORT_SECTIONS,
  type ChartId,
  type SectionId,
} from "../../../shared/report-layout";
import {
  DEFAULT_LAYOUT,
  REPORT_CHARTS,
  REPORT_SECTIONS,
  REQUIRED_REPORT_SECTIONS,
  type ChartId,
  type ReportLayout,
  type SectionId,
} from "../../../shared/report-layout";

export type ReportChoices = {
  charts: ChartId[];
  sections: { id: SectionId; on: boolean }[];
};

export function choicesFromLayout(layout: ReportLayout): ReportChoices {
  const sections = [...layout.sections];
  // Restore the printable order from legacy artifacts while meeting today's
  // required-section rules when generating a new copy.
  if (!sections.includes("summary")) sections.unshift("summary");
  if (!sections.includes("audit")) sections.push("audit");
  return {
    charts: [...layout.charts],
    sections: [
      ...sections.map((id) => ({ id, on: true })),
      ...REPORT_SECTIONS.filter(({ id }) => !sections.includes(id)).map(
        ({ id }) => ({ id, on: false }),
      ),
    ],
  };
}

export const DEFAULT_CHOICES = choicesFromLayout(DEFAULT_LAYOUT);

const chartIds = new Set<string>(REPORT_CHARTS.map((chart) => chart.id));
const sectionIds = new Set<string>(REPORT_SECTIONS.map((s) => s.id));

/** Restore a draft only if it was edited against the current saved report. */
export function parseChoices(
  raw: string | null,
  baseReport: string | null = null,
  fallback: ReportChoices = DEFAULT_CHOICES,
): ReportChoices {
  if (!raw) return fallback;
  try {
    const stored = JSON.parse(raw) as
      | Partial<ReportChoices>
      | { baseReport: string | null; choices: Partial<ReportChoices> }
      | null;
    if (!stored || typeof stored !== "object") return fallback;
    const value =
      "baseReport" in stored
        ? stored.baseReport === baseReport
          ? stored.choices
          : null
        : baseReport === null
          ? stored
          : null;
    if (!value || !Array.isArray(value.sections)) return fallback;
    const charts = Array.isArray(value.charts)
      ? value.charts.filter((id): id is ChartId => chartIds.has(id))
      : fallback.charts;
    const seen = new Set<string>();
    const sections = value.sections
      .filter(
        (s): s is { id: SectionId; on: boolean } =>
          !!s && sectionIds.has(s.id) && !seen.has(s.id) && !!seen.add(s.id),
      )
      .map((s) => ({
        id: s.id,
        on: REQUIRED_REPORT_SECTIONS.includes(
          s.id as (typeof REQUIRED_REPORT_SECTIONS)[number],
        )
          ? true
          : s.on !== false,
      }));
    for (const s of fallback.sections) if (!seen.has(s.id)) sections.push(s);
    return { charts: [...new Set(charts)], sections };
  } catch {
    return fallback;
  }
}

export const choicesKey = (projectId: string | undefined, runId: string) =>
  `valueiq.report.${projectId ?? "sample"}.${runId}`;

export function useReportChoices(
  key: string,
  saved?: { id: string; layout: ReportLayout },
) {
  const baseReport = saved?.id ?? null;
  const [initial] = useState(() =>
    saved ? choicesFromLayout(saved.layout) : DEFAULT_CHOICES,
  );
  const [choices, setChoices] = useState(initial);
  useEffect(() => {
    try {
      setChoices(
        parseChoices(window.localStorage.getItem(key), baseReport, initial),
      );
    } catch {
      setChoices(initial);
    }
  }, [baseReport, initial, key]);
  const update = useCallback(
    (change: (current: ReportChoices) => ReportChoices) =>
      setChoices((current) => {
        const next = change(current);
        try {
          window.localStorage.setItem(
            key,
            JSON.stringify({ baseReport, choices: next }),
          );
        } catch {
          // Storage can be unavailable (private mode); the choice still applies
          // for this page view.
        }
        return next;
      }),
    [baseReport, key],
  );
  const toggleChart = useCallback(
    (id: ChartId) =>
      update((current) => ({
        ...current,
        charts: current.charts.includes(id)
          ? current.charts.filter((chart) => chart !== id)
          : [...current.charts, id],
      })),
    [update],
  );
  const reset = () => {
    setChoices(DEFAULT_CHOICES);
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Reset remains available with browser storage disabled.
    }
  };
  return { choices, update, toggleChart, reset };
}
