import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOrg } from "@/lib/db/org";
import { useAuth } from "@/lib/haseem/auth";
import { supabase } from "@/integrations/supabase/client";
import { calculateFinancialReport, loadFinancialReportData } from "./financial-reports";

export function useFinancialReport(from: string, to: string) {
  const { currentOrgId, currentOrg, ready } = useOrg();
  const { user } = useAuth();
  const enabled = ready && !!currentOrgId && !!user;
  const query = useQuery({
    queryKey: ["financial-reports", user?.id, currentOrgId],
    enabled,
    queryFn: () => loadFinancialReportData(supabase, currentOrgId!),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const result = useMemo(() => {
    if (!enabled || !query.data) return { report: null, error: "" };
    try {
      return { report: calculateFinancialReport(query.data, from, to), error: "" };
    } catch (e) {
      return { report: null, error: e instanceof Error ? e.message : "تعذر حساب التقرير" };
    }
  }, [enabled, query.data, from, to]);
  const error = query.isError
    ? "تعذر تحميل جميع بيانات التقرير. أعد المحاولة؛ لا تعتمد بيانات جزئية."
    : result.error;
  return {
    report: result.report,
    error,
    loading: enabled && query.isFetching,
    enabled,
    blocked:
      !enabled || query.isFetching || !!error || !result.report || result.report.issues.length > 0,
    refresh: () => {
      void query.refetch();
    },
    organization: currentOrg?.name || "",
    currency: currentOrg?.currency || "SAR",
  };
}
