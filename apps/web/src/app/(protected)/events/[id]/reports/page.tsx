import { notFound } from "next/navigation";
import { z } from "zod";
import { requireServerSession } from "@/lib/auth/bff-session";
import { filters } from "@/lib/reports/model";
import { Reports } from "@/components/reports/reports";
import "./reports.css";

export default async function ReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  await requireServerSession("/events/" + id + "/reports");
  const query = await searchParams;
  const initial = Object.fromEntries(
    Object.entries(query).filter(([key]) =>
      ["from", "to", "status", "type", "currency"].includes(key),
    ),
  );
  const parsed = filters.safeParse(initial);
  if (!parsed.success || (parsed.data.from && parsed.data.to && parsed.data.from > parsed.data.to))
    notFound();
  const selected = Object.fromEntries(
    Object.entries(parsed.data).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
  return <Reports key={JSON.stringify(selected)} id={id.toLowerCase()} initialFilters={selected} />;
}
