import type { ChartData, ChartOptions } from "chart.js";
import { Chart } from "primereact/chart";
import { useMemo } from "react";

import { EmptyState } from "./card";

export const CHART_COLORS = {
  blue: "#2563eb",
  navy: "#1e3a5f",
  sky: "#8db4f0",
  green: "#2f8f5b",
  amber: "#d99a1e",
  red: "#c8453b",
  slate: "#94a3b8",
};

export type Slice = { label: string; value: number; color: string };

const font = { family: '"Inter var", Inter, sans-serif', size: 11.5 };
const tooltip = {
  backgroundColor: "#0f1c2e",
  padding: 10,
  cornerRadius: 4,
  titleFont: { ...font, weight: 600 },
  bodyFont: font,
  boxPadding: 4,
};

const doughnutOptions: ChartOptions<"doughnut"> = {
  cutout: "72%",
  maintainAspectRatio: false,
  plugins: { legend: { display: false }, tooltip },
  animation: { duration: 300 },
};

export function DoughnutChart({ slices, caption }: { slices: Slice[]; caption: string }) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const data = useMemo<ChartData<"doughnut">>(
    () => ({
      labels: slices.map((slice) => slice.label),
      datasets: [{ data: slices.map((slice) => slice.value), backgroundColor: slices.map((s) => s.color), borderWidth: 2, borderColor: "#fff" }],
    }),
    [slices],
  );
  if (!total) return <EmptyState icon="pi pi-chart-pie" text="No data to display yet." />;
  return (
    <div className="flex w-full flex-col items-center gap-8 sm:flex-row sm:px-2">
      <div className="relative h-[150px] w-[150px] shrink-0">
        <Chart type="doughnut" data={data} options={doughnutOptions} className="h-full w-full" />
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-semibold tabular-nums text-gray-900">{total}</span>
          <span className="text-[11px] text-gray-500">{caption}</span>
        </div>
      </div>
      <ul className="w-full min-w-0 flex-1 space-y-2">
        {slices.map((slice) => (
          <li key={slice.label} className="flex items-center gap-2 text-[13px]">
            <span className="h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: slice.color }} />
            <span className="min-w-0 flex-1 truncate text-gray-600">{slice.label}</span>
            <span className="font-medium tabular-nums text-gray-900">{slice.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function axisOptions(horizontal: boolean, legend: boolean): ChartOptions {
  const value = { beginAtZero: true, ticks: { precision: 0, font, color: "#6b7280" }, grid: { color: "#eef0f3" }, border: { display: false } };
  const category = { ticks: { font, color: "#4b5563" }, grid: { display: false }, border: { color: "#e2e5ea" } };
  return {
    indexAxis: horizontal ? "y" : "x",
    maintainAspectRatio: false,
    animation: { duration: 300 },
    interaction: { mode: "index", intersect: false },
    plugins: {
      tooltip,
      legend: { display: legend, position: "top", align: "end", labels: { font, boxWidth: 10, boxHeight: 10, color: "#4b5563" } },
    },
    scales: horizontal ? { x: value, y: category } : { x: category, y: value },
  };
}

const horizontalOptions = axisOptions(true, false);
const verticalOptions = axisOptions(false, false);

export function BarChart({ slices, horizontal = false, height = 180 }: { slices: Slice[]; horizontal?: boolean; height?: number }) {
  const data = useMemo<ChartData<"bar">>(
    () => ({
      labels: slices.map((slice) => slice.label),
      datasets: [
        { label: "Count", data: slices.map((s) => s.value), backgroundColor: slices.map((s) => s.color), borderRadius: 2, maxBarThickness: horizontal ? 16 : 36 },
      ],
    }),
    [slices, horizontal],
  );
  if (!slices.some((slice) => slice.value > 0)) return <EmptyState icon="pi pi-chart-bar" text="No data to display yet." />;
  return <Chart type="bar" data={data} options={horizontal ? horizontalOptions : verticalOptions} style={{ height }} />;
}

const trendOptions = axisOptions(false, true);

export function TrendChart({
  labels,
  series,
  height = 220,
}: {
  labels: string[];
  series: Array<{ label: string; data: number[]; color: string }>;
  height?: number;
}) {
  const data = useMemo<ChartData<"line">>(
    () => ({
      labels,
      datasets: series.map((s) => ({
        label: s.label,
        data: s.data,
        borderColor: s.color,
        backgroundColor: s.color,
        borderWidth: 2,
        pointRadius: 3,
        pointHoverRadius: 5,
        tension: 0.2,
      })),
    }),
    [labels, series],
  );
  if (!series.some((s) => s.data.some((v) => v > 0))) return <EmptyState icon="pi pi-chart-line" text="No activity in this period." />;
  return <Chart type="line" data={data} options={trendOptions} style={{ height }} />;
}
