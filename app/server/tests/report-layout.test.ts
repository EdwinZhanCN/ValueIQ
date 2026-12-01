// The report layout: the parser's whitelist rules, and the PDF template
// printing exactly the chosen sections (numbered in order) and charts.
import { readFileSync } from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb } from "pdf-lib";
import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";
import { renderEngineReport } from "../report-pdf.server.mjs";
import type { ResultOutput } from "../../../shared/output";
import {
  DEFAULT_LAYOUT,
  MAX_REPORT_COVER_FIELD_LENGTH,
  REPORT_LAYOUT_VERSION,
  REPORT_PRESETS,
  parseReportLayout,
  storedLayout,
} from "../../../shared/report-layout";

const json = JSON.stringify;

describe("parseReportLayout", () => {
  it("uses the default layout when neither field is sent", () => {
    expect(parseReportLayout()).toEqual({
      ok: true,
      layout: DEFAULT_LAYOUT,
    });
  });

  it.each(["standard", "executive", "financial"] as const)(
    "loads the shared %s preset",
    (preset) => {
      expect(parseReportLayout({ version: "2", preset })).toEqual({
        ok: true,
        layout: REPORT_PRESETS[preset],
      });
    },
  );

  it("keeps custom section order and puts charts in their fixed order", () => {
    const parsed = parseReportLayout({
      version: "2",
      preset: "custom",
      sections: json(["risks", "summary", "charts", "audit"]),
      charts: json(["npv_adoption", "driver_mix"]),
    });
    expect(parsed).toEqual({
      ok: true,
      layout: {
        version: REPORT_LAYOUT_VERSION,
        preset: "custom",
        sections: ["risks", "summary", "charts", "audit"],
        charts: ["driver_mix", "npv_adoption"],
      },
    });
  });

  it("drops the charts when the Charts section is out, without an error", () => {
    expect(
      parseReportLayout({
        sections: json(["summary", "audit"]),
        charts: json(["waterfall"]),
      }),
    ).toEqual({
      ok: true,
      layout: {
        version: 2,
        preset: "custom",
        sections: ["summary", "audit"],
        charts: [],
      },
    });
  });

  it("allows the Charts section with no charts", () => {
    expect(
      parseReportLayout({
        sections: json(["summary", "charts", "audit"]),
        charts: json([]),
      }),
    ).toEqual({
      ok: true,
      layout: {
        version: 2,
        preset: "custom",
        sections: ["summary", "charts", "audit"],
        charts: [],
      },
    });
  });

  it("requires summary and audit in every newly generated report", () => {
    expect(
      parseReportLayout({
        sections: json(["summary", "charts"]),
        charts: json([]),
      }),
    ).toEqual({ ok: false, error: "Audit trail is required in every report." });
    expect(
      parseReportLayout({
        sections: json(["charts", "audit"]),
        charts: json([]),
      }),
    ).toEqual({ ok: false, error: "Summary is required in every report." });
  });

  it("normalizes bounded display-only cover fields", () => {
    expect(
      parseReportLayout({
        version: "2",
        preset: "executive",
        title: "  Funding decision  ",
        preparedFor: "Board",
        preparedBy: "   ",
      }),
    ).toEqual({
      ok: true,
      layout: {
        ...REPORT_PRESETS.executive,
        cover: { title: "Funding decision", preparedFor: "Board" },
      },
    });
    expect(
      parseReportLayout({
        version: "2",
        preset: "standard",
        title: "x".repeat(MAX_REPORT_COVER_FIELD_LENGTH + 1),
      }).ok,
    ).toBe(false);
    expect(
      parseReportLayout({
        version: "2",
        preset: "standard",
        preparedBy: "ValueIQ\nAdmin",
      }).ok,
    ).toBe(false);
  });

  it("refuses unsupported versions, presets and altered preset definitions", () => {
    expect(parseReportLayout({ version: "3", preset: "standard" }).ok).toBe(
      false,
    );
    expect(parseReportLayout({ version: "2", preset: "brief" }).ok).toBe(false);
    expect(
      parseReportLayout({
        version: "2",
        preset: "executive",
        sections: json(DEFAULT_LAYOUT.sections),
        charts: json(DEFAULT_LAYOUT.charts),
      }).ok,
    ).toBe(false);
  });

  it.each([
    [json(["summary", "bogus"]), json([])],
    [json([]), json([])],
    [json(["summary", "summary"]), json([])],
    [json(["summary", "audit"]), json(["pie"])],
    [json(["summary", "audit"]), json(["waterfall", "waterfall"])],
    ["summary", json([])],
    [json({ summary: true }), json([])],
    [json(["summary", 3]), json([])],
  ])("refuses sections %s with charts %s", (sections, charts) => {
    expect(parseReportLayout({ sections, charts }).ok).toBe(false);
  });

  it("reads version 2 and legacy stored layouts without rewriting history", () => {
    expect(storedLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(storedLayout({ sections: ["audit"], charts: [] })).toEqual({
      version: 1,
      sections: ["audit"],
      charts: [],
    });
    expect(storedLayout(REPORT_PRESETS.financial)).toEqual(
      REPORT_PRESETS.financial,
    );
    expect(storedLayout({ sections: ["nope"], charts: [] })).toEqual(
      DEFAULT_LAYOUT,
    );
  });
});

describe("renderEngineReport with a layout", () => {
  const data = JSON.parse(
    readFileSync("docs/research/samples/sample-result.json", "utf8"),
  ) as ResultOutput;
  const fonts = {
    regular: readFileSync("app/assets/report-regular.ttf"),
    bold: readFileSync("app/assets/report-bold.ttf"),
  };
  const text = async (bytes: Uint8Array) =>
    (await extractText(await getDocumentProxy(bytes), { mergePages: true }))
      .text;
  const headings = (t: string) =>
    [...t.matchAll(/^(\d\d) ([A-Z][a-z]+(?: [a-z]+)*)$/gm)].map(
      (m) => `${m[1]} ${m[2]}`,
    );

  it("prints the default sections and the three standard charts", async () => {
    const report = await renderEngineReport({
      PDFDocument,
      rgb,
      fontkit,
      fonts,
      data,
      projectName: "Golden Gate",
    });
    const t = await text(report.bytes);
    expect(report.sections).toHaveLength(9);
    expect(report.charts).toEqual(["waterfall", "npv_discount", "driver_mix"]);
    expect(headings(t)[0]).toBe("01 Executive summary");
    expect(t).toContain("DECISION SUMMARY");
    expect(t).toContain("REPORT DETAILS");
    expect(t).toContain("APPENDIX");
    expect(t).toContain("Project Golden Gate");
    expect(t).toContain(`Run ${data.meta.run_id}`);
    expect(t).toContain("About 11 months");
    expect(t).not.toContain("uniform-flow assumption");
    expect(t).toContain("$127,956.73");
    expect(
      report.layout
        .filter((item) => item.kind === "report-layer")
        .map((item) => item.title),
    ).toEqual(["Decision summary", "Report details", "Appendix"]);
    expect(
      report.layout.some(
        (item) => item.kind === "table-row" && item.numericColumns?.length,
      ),
    ).toBe(true);
  });

  it("repeats table headers for a long driver ledger", async () => {
    const stress = structuredClone(data);
    const driver = stress.result.drivers[0]!;
    const step = driver.steps[0]!;
    driver.steps = Array.from({ length: 28 }, (_, index) => ({
      ...structuredClone(step),
      ref: `A${index + 1}`,
      order: index + 1,
      label: `Documented calculation step ${index + 1} with a deliberately descriptive label`,
    }));
    const report = await renderEngineReport({
      PDFDocument,
      rgb,
      fontkit,
      fonts,
      data: stress,
      projectName: "Pagination stress case",
    });
    expect(
      report.layout.some(
        (item) => item.kind === "table-header" && item.repeated,
      ),
    ).toBe(true);
    expect(await text(report.bytes)).toContain("Time savings · continued");
  });

  it("plots available capacity-inclusive sensitivity when hard NPV is unavailable", async () => {
    const capacityOnly = structuredClone(data);
    for (const point of capacityOnly.result.sensitivity.discount_rate)
      point.npv_hard = null;
    const report = await renderEngineReport({
      PDFDocument,
      rgb,
      fontkit,
      fonts,
      data: capacityOnly,
      layout: {
        version: 2,
        preset: "custom",
        sections: ["summary", "charts", "audit"],
        charts: ["npv_discount"],
      },
    });
    const t = await text(report.bytes);
    expect(t).toContain("Blue: capacity-inclusive");
    expect(t).not.toContain("No data points were supplied");
    expect(t).not.toContain("Teal: hard savings");
  });

  it("fits every year of a supported 20-year horizon in the ledger and chart", async () => {
    const stress = structuredClone(data);
    stress.meta.horizon_years = 20;
    const years = Array.from({ length: 20 }, (_, index) => index + 1);
    for (const driver of stress.result.drivers) {
      driver.annual = years.map((year) => ({ year, benefit: year }));
      for (const step of driver.steps) step.by_year = years.map((year) => year);
    }
    const [first, year] = stress.result.cash_flows;
    stress.result.cash_flows = [
      first!,
      ...years.map((number) => ({ ...year!, year: number })),
    ];
    const report = await renderEngineReport({
      PDFDocument,
      rgb,
      fontkit,
      fonts,
      data: stress,
      layout: {
        version: 2,
        preset: "custom",
        sections: ["summary", "results", "charts", "audit"],
        charts: ["hard_capacity"],
      },
    });
    const t = await text(report.bytes);
    expect(t).toContain("Years 19–20");
    expect(t).toContain("Horizon total");
    expect(t).toContain("Hard vs. capacity · benefit by year · continued");
    expect(t).toContain("Year 20");
    expect(report.charts).toEqual(["hard_capacity"]);
  });

  it("consolidates missing measurement fields in the audit appendix", async () => {
    const missing = structuredClone(data);
    const plan = missing.result.measurement_plan.time_savings!;
    plan.metric = "Not specified";
    plan.baseline = "Not specified";
    plan.baseline_source = "Not specified";
    plan.owner = "Not specified";
    plan.frequency = "Not specified";
    missing.result.drivers[0]!.measured_by = "Not specified";
    const report = await renderEngineReport({
      PDFDocument,
      rgb,
      fontkit,
      fonts,
      data: missing,
      projectName: "Missing measurement case",
    });
    const t = await text(report.bytes);
    expect(t.match(/Details to confirm/g)).toHaveLength(1);
    expect(t).toContain("baseline source");
    expect(t).toContain("measurement method");
    expect(t).not.toContain("Not specified");
  });

  it("wraps long project names and replaces unsupported display glyphs", async () => {
    const report = await renderEngineReport({
      PDFDocument,
      rgb,
      fontkit,
      fonts,
      data,
      projectName:
        "A deliberately long Golden Gate modernization project name for the executive committee 🚀",
      layout: {
        version: 2,
        preset: "custom",
        sections: ["summary", "audit"],
        charts: [],
      },
    });
    const t = await text(report.bytes);
    expect(t).toContain("A deliberately long Golden Gate modernization");
    expect(t).toContain("committee ?");
  });

  it("prints cover details as literal text alongside the project identity", async () => {
    const report = await renderEngineReport({
      PDFDocument,
      rgb,
      fontkit,
      fonts,
      data,
      projectName: "Golden Gate",
      layout: {
        version: 2,
        preset: "custom",
        sections: ["summary", "audit"],
        charts: [],
        cover: {
          title: "Third Floor <Review> & Plan",
          preparedFor: "Investment committee",
          preparedBy: "A".repeat(120),
        },
      },
    });
    const t = await text(report.bytes);
    expect(t).toContain("Third Floor <Review> & Plan");
    expect(t).toContain("Project · Golden Gate");
    expect(t).toContain("Prepared for · Investment committee");
    expect(t.replace(/\s/g, "")).toContain("A".repeat(120));
    expect(t).toContain("$127,956.73");
  });

  it("prints only the chosen sections, numbered in their order", async () => {
    const report = await renderEngineReport({
      PDFDocument,
      rgb,
      fontkit,
      fonts,
      data,
      layout: {
        version: 2,
        preset: "custom",
        sections: ["risks", "charts", "summary", "audit"],
        charts: ["npv_haircut", "hard_capacity", "npv_adoption"],
      },
    });
    const t = await text(report.bytes);
    expect(headings(t)).toEqual([
      "01 Risks of doing nothing vs proceeding",
      "02 Charts",
      "03 Executive summary",
      "04 Appendix and audit trail",
    ]);
    expect(report.charts).toEqual([
      "npv_adoption",
      "npv_haircut",
      "hard_capacity",
    ]);
    expect(t).toContain("NPV by evidence discount");
    expect(t).not.toContain("Measurement plan");
    expect(t).toContain("$127,956.73");
  });
});
