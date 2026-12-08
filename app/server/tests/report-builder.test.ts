import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import fixture from "../../../engine/fixtures/round1/r1-result.json";
import { parseRunOutput } from "../../../shared/output";
import { ReportBuilder } from "../../components/output/report-builder";
import { SensitivityChart } from "../../components/output/charts";
import {
  choicesFromLayout,
  parseChoices,
} from "../../components/output/report-choices";
import {
  createReportLayout,
  DEFAULT_LAYOUT,
  REPORT_PRESETS,
} from "../../../shared/report-layout";

describe("report builder", () => {
  it("plots capacity-inclusive sensitivity without a hard-savings series", () => {
    const html = renderToStaticMarkup(
      createElement(SensitivityChart, {
        axisLabel: "Discount rate (%)",
        points: [
          { x: 5, npv_hard: null, npv_capacity_inclusive: 1000 },
          { x: 10, npv_hard: null, npv_capacity_inclusive: 700 },
        ],
      }),
    );
    expect(html).toContain('class="output-series-capacity"');
    expect(html).not.toContain('class="output-series-hard"');
    expect(html.match(/<circle/g)).toHaveLength(2);
  });

  it("offers section and chart choices and plain-language contents", () => {
    const output = parseRunOutput(fixture);
    if (output.kind !== "result") throw new Error("Expected result fixture");
    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(ReportBuilder, {
          output,
          project: { id: "project-demo", name: "Demo project" },
          reports: [],
          savedReport: null,
        }),
      ),
    );

    expect(html).toContain('type="checkbox"');
    expect(html).toContain("Generate standard PDF");
    expect(html).toContain("Customize report");
    expect(html).toContain("Generate customized PDF");
    expect(html).toContain("Reset to standard report");
    expect(html).toMatch(
      /<details(?![^>]*\bopen\b)[^>]*><summary[^>]*>Customize report/,
    );
    expect(html).toContain("9 sections · 3 charts · audit appendix included");
    expect(html).toContain("Report outline");
    expect(html).toContain("Gross → adjusted");
    expect(html).toContain("NPV by discount rate");
    expect(html).toContain("Driver mix");
    expect(html).toContain("Details to confirm");
    expect(html).toContain("Decision summary");
    expect(html).toContain("Report details");
    expect(html).toContain("Appendix");
    expect(html).toContain("Confidence 94%, based on 7 documented inputs.");
    expect(html).toContain("About 11 months");
    expect(html).not.toContain("uniform-flow assumption");
    expect(html).not.toContain("Not specified");
    expect(html).not.toContain("recapture_pct");
    expect(html).toContain("Freed time used productively (%)");
    expect(html).toContain('name="version" value="2"');
    expect(html).toContain('name="preset" value="standard"');
    expect(html).toMatch(
      /<input[^>]*disabled[^>]*aria-label="Include Summary"/,
    );
    expect(html).toMatch(
      /<input[^>]*disabled[^>]*aria-label="Include Audit trail"/,
    );
  });

  it.each(Object.values(REPORT_PRESETS))(
    "restores the exact $preset section order and charts independently of the draft",
    (preset) => {
      const choices = choicesFromLayout(preset);
      expect(
        createReportLayout(
          choices.sections
            .filter((section) => section.on)
            .map((section) => section.id),
          choices.charts,
        ),
      ).toEqual(preset);
    },
  );

  it("restores required sections from an older browser draft", () => {
    const choices = parseChoices(
      JSON.stringify({
        charts: DEFAULT_LAYOUT.charts,
        sections: [
          { id: "summary", on: false },
          { id: "audit", on: false },
          { id: "risks", on: false },
        ],
      }),
    );

    expect(
      choices.sections.find((section) => section.id === "summary")?.on,
    ).toBe(true);
    expect(choices.sections.find((section) => section.id === "audit")?.on).toBe(
      true,
    );
    expect(choices.sections.find((section) => section.id === "risks")?.on).toBe(
      false,
    );
  });

  it("prefers the newest saved layout to a stale draft", () => {
    const saved = choicesFromLayout(REPORT_PRESETS.executive);
    const draft = choicesFromLayout(REPORT_PRESETS.financial);
    const raw = JSON.stringify({ baseReport: "older-report", choices: draft });
    expect(parseChoices(raw, "newest-report", saved)).toEqual(saved);
    expect(parseChoices(raw, "older-report", saved)).toEqual(draft);
  });

  it("adds required sections when creating a new copy of a legacy report", () => {
    const choices = choicesFromLayout({
      version: 1,
      sections: ["risks"],
      charts: [],
    });
    expect(choices.sections.filter(({ on }) => on).map(({ id }) => id)).toEqual(
      ["summary", "risks", "audit"],
    );
  });
});
