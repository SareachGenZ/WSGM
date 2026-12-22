import { AuditHistory } from "@/components/account/audit-history";
import type { AuditSearch } from "@/lib/audit";
export default async function Page({ searchParams }: { searchParams: Promise<AuditSearch> }) {
  return <AuditHistory scope="admin" search={await searchParams} />;
}
