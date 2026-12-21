import { notFound } from "next/navigation";
import { z } from "zod";
import { AuditHistory } from "@/components/account/audit-history";
import type { AuditSearch } from "@/lib/audit";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<AuditSearch>;
}) {
  const scope = z
    .uuid()
    .toLowerCase()
    .safeParse((await params).id);
  if (!scope.success) notFound();
  return <AuditHistory scope={scope.data} search={await searchParams} />;
}
