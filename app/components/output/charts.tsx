import { useId, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { plainLanguage } from "../../lib/output-presentation";
import {
  confidence,
  labels,
  money,
  type ResultSample,
  type SensitivityPoint,
} from "./samples";

/** Optional non-selection content rendered in the chart header. */
export type ChartSlot = { action?: ReactNode };

export function Chart({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
} & ChartSlot) {
  return (
    <section className="output-card output-chart">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h3>{title}</h3>
          <p className="output-muted">{description}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function AdjustmentChart({
  result,
  currency = "USD",
  action,
}: {
  currency?: string;
  result: ResultSample["result"];
} & ChartSlot) {
  const points = result.charts.waterfall;
  const max = Math.max(1, ...points.map((point) => point.value));
  return (
    <Chart
      title="Gross → adjusted"
      description="Undiscounted benefit over the horizon, level by level"
      action={action}
    >
      <div className="output-levels">
        {points.map((point) => (
          <div key={point.label}>
            <div>
              <span>{plainLanguage(point.label)}</span>
              <strong>{money(point.value, currency)}</strong>
            </div>
            <div className="output-bar-track">
              <div
                className="output-bar"
                style={{ width: `${(point.value / max) * 100}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </Chart>
  );
}

export function ContributionChart({
  result,
  currency = "USD",
  action,
}: {
  currency?: string;
  result: ResultSample["result"];
} & ChartSlot) {
  const points = result.charts.driver_contribution;
  const max = Math.max(1, ...points.map((point) => point.value));
  return (
    <Chart
      title="Driver mix"
      description="Adjusted, undiscounted benefit · classifications stay separate"
      action={action}
    >
      <div className="output-levels">
        {points.map((point) => {
          const driver = result.drivers.find(
            (driver) => driver.id === point.driver,
          );
          return (
            <div key={point.driver}>
              <div>
                <span>
                  {driver?.label ?? point.driver}
                  <small>{labels[driver?.label_class ?? ""]}</small>
                </span>
                <strong>
                  {money(point.value, currency)}
                  <small>
                    {driver ? confidence(driver.share_of_benefit) : ""} of
                    benefit
                  </small>
                </strong>
              </div>
              <div className="output-bar-track">
                <div
                  className={`output-bar output-bar-${driver?.label_class ?? "capacity_value"}`}
                  style={{ width: `${(point.value / max) * 100}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </Chart>
  );
}

export function SensitivityChart({
  points,
  axisLabel,
  title = "NPV sensitivity",
  currency = "USD",
  action,
}: {
  currency?: string;
  points: SensitivityPoint[];
  axisLabel: string;
  title?: string;
} & ChartSlot) {
  const id = useId();
  const series = [
    { key: "npv_hard", css: "hard", label: "Hard savings" },
    {
      key: "npv_capacity_inclusive",
      css: "capacity",
      label: "Capacity-inclusive",
    },
  ] as const;
  const available = series.filter(({ key }) =>
    points.some((point) => point[key] !== null),
  );
  const values = points
    .flatMap((point) => [point.npv_hard, point.npv_capacity_inclusive])
    .filter((value) => value !== null);
  const min = Math.min(0, ...values),
    max = Math.max(1, ...values);
  const xs = points.map((point) => point.x),
    xmin = Math.min(...xs),
    xmax = Math.max(...xs);
  const x = (value: number) =>
    100 + ((value - xmin) / (xmax - xmin || 1)) * 620;
  const y = (value: number) => 235 - ((value - min) / (max - min)) * 190;
  return (
    <Chart title={title} description={axisLabel} action={action}>
      {available.length === 0 ? (
        <p className="output-muted">No sensitivity values are available.</p>
      ) : (
        <svg
          viewBox="0 0 780 290"
          role="img"
          aria-labelledby={`${id}-title ${id}-desc`}
          className="output-line-chart"
        >
          <title id={`${id}-title`}>NPV sensitivity</title>
          <desc id={`${id}-desc`}>
            {available.map(({ label }) => label).join(" and ")} NPV. Exact
            values are in the table below.
          </desc>
          {[min, 0, max].map((tick, index) => (
            <g key={index}>
              <line
                x1="100"
                x2="730"
                y1={y(tick)}
                y2={y(tick)}
                className="output-grid-line"
              />
              <text x="90" y={y(tick) + 4} textAnchor="end">
                {money(tick, currency)}
              </text>
            </g>
          ))}
          {available.map(({ key, css, label }) => (
            <g key={key} className={`output-series-${css}`}>
              <path
                fill="none"
                strokeWidth="3"
                d={points
                  .map(({ x: at, [key]: value }, index) =>
                    value === null
                      ? ""
                      : `${points[index - 1]?.[key] != null ? "L" : "M"}${x(at)},${y(value)}`,
                  )
                  .join(" ")}
              />
              {points.map(({ x: at, [key]: value }) =>
                value === null ? null : (
                  <circle key={at} cx={x(at)} cy={y(value)} r="4">
                    <title>{`${axisLabel}: ${at}; ${label} NPV: ${money(value, currency)}`}</title>
                  </circle>
                ),
              )}
            </g>
          ))}
          {points.map((point) => (
            <text key={point.x} x={x(point.x)} y="263" textAnchor="middle">
              {point.x}
            </text>
          ))}
        </svg>
      )}
      {available.length > 0 && (
        <div className="output-legend">
          {available.map(({ key, css, label }) => (
            <span key={key}>
              <i className={`output-dot-${css}`} />
              {label}
            </span>
          ))}
        </div>
      )}
      <details className="output-details">
        <summary>
          Chart inputs <ChevronDown size={14} aria-hidden="true" />
        </summary>
        <div className="output-table-wrap">
          <table>
            <caption className="sr-only">Exact sensitivity values</caption>
            <thead>
              <tr>
                <th>{axisLabel}</th>
                <th>NPV · hard</th>
                <th>NPV · capacity-inclusive</th>
              </tr>
            </thead>
            <tbody>
              {points.map((point) => (
                <tr key={point.x}>
                  <td>{point.x}</td>
                  <td>{money(point.npv_hard, currency)}</td>
                  <td>{money(point.npv_capacity_inclusive, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Chart>
  );
}

/** Yearly hard vs capacity/avoided-loss benefit, as supplied in cash_flows. */
export function HardCapacityChart({
  result,
  currency = "USD",
  action,
}: {
  currency?: string;
  result: ResultSample["result"];
} & ChartSlot) {
  const rows = result.cash_flows.filter((row) => row.year > 0);
  const max = Math.max(
    1,
    ...rows.flatMap((row) => [row.benefits_hard, row.benefits_capacity]),
  );
  return (
    <Chart
      title="Hard vs. capacity"
      description="Undiscounted benefit by year · capacity and avoided loss are not cash"
      action={action}
    >
      <div className="output-levels">
        {rows.map((row) => (
          <div key={row.year}>
            <div>
              <span>Year {row.year}</span>
              <strong>
                {money(row.benefits_hard, currency)}
                <small>
                  hard · {money(row.benefits_capacity, currency)} capacity
                </small>
              </strong>
            </div>
            <div className="output-bar-track">
              <div
                className="output-bar output-bar-hard_savings"
                style={{ width: `${(row.benefits_hard / max) * 100}%` }}
              />
            </div>
            <div className="output-bar-track">
              <div
                className="output-bar"
                style={{ width: `${(row.benefits_capacity / max) * 100}%` }}
              />
            </div>
          </div>
        ))}
      </div>
      <div className="output-legend">
        <span>
          <i className="output-dot-hard" />
          Hard savings
        </span>
        <span>
          <i className="output-dot-capacity" />
          Capacity / avoided loss
        </span>
      </div>
    </Chart>
  );
}
