import { Bar, BarChart, CartesianGrid, XAxis } from "recharts";

import { Calendar } from "@/components/ui/calendar";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";

const chartData = [
  { month: "Jan", food: 186, travel: 80 },
  { month: "Feb", food: 305, travel: 200 },
  { month: "Mar", food: 237, travel: 120 },
  { month: "Apr", food: 73, travel: 190 },
];

const chartConfig = {
  food: { label: "Food", color: "#e11d48" },
  travel: { label: "Travel", color: "#2563eb" },
} satisfies ChartConfig;

const fakeTooltipPayload = [
  {
    dataKey: "food",
    name: "food",
    value: 305,
    color: "#e11d48",
    payload: { fill: "#e11d48" },
  },
  {
    dataKey: "travel",
    name: "travel",
    value: 200,
    color: "#2563eb",
    payload: { fill: "#2563eb" },
  },
] as never;

export default function StyleRepairCheck() {
  return (
    <div className="flex flex-col gap-8 p-8 bg-white min-h-screen" data-testid="style-repair-check">
      <section>
        <h2 className="mb-2 text-sm font-semibold">Calendar (cell-size vars)</h2>
        <div className="rounded-md border w-fit" data-testid="calendar-block">
          <Calendar mode="single" selected={new Date(2026, 6, 11)} defaultMonth={new Date(2026, 6, 1)} />
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold">Chart legend + tooltip swatches</h2>
        <div className="w-[480px]" data-testid="chart-block">
          <ChartContainer config={chartConfig} className="h-[220px] w-full">
            <BarChart data={chartData}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="month" tickLine={false} axisLine={false} />
              <Bar dataKey="food" fill="var(--color-food)" radius={4} />
              <Bar dataKey="travel" fill="var(--color-travel)" radius={4} />
              <ChartLegend content={<ChartLegendContent />} />
            </BarChart>
          </ChartContainer>
        </div>
        <div className="mt-4 w-fit" data-testid="tooltip-block">
          <ChartContainer config={chartConfig} className="h-auto w-auto aspect-auto">
            <ChartTooltipContent
              active
              label="Feb"
              payload={fakeTooltipPayload}
            />
          </ChartContainer>
        </div>
      </section>
    </div>
  );
}
