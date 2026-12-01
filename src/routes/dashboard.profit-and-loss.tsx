import { createFileRoute, redirect } from "@tanstack/react-router";

// Both navigation paths use the same posted-ledger income statement.
export const Route = createFileRoute("/dashboard/profit-and-loss")({
  beforeLoad: () => {
    throw redirect({ to: "/reports/profit-and-loss", replace: true });
  },
});
