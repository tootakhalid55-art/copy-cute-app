# Business dashboard review — December 2026

## Verified problems corrected

- The dashboard summed at most 500 records from each legacy collection. It now reads all pages with a stable document key and an organization filter.
- Receivables were calculated using the full value of invoices that were not marked paid, ignoring partial allocations. Open invoice balances now come from the existing settlement view.
- The overdue widget summed only its top five parties and silently disappeared on errors. Summary totals now include all qualifying invoices; only the displayed work list is limited. Errors prevent incomplete balances being presented as valid zeros.
- The previous “net profit” was VAT-inclusive invoice sales minus purchases and expenses, and the “cash” figure counted vouchers regardless of status. These unsupported accounting labels have been removed; users can open the ledger profit-and-loss report.
- Amounts in different currencies were added together. The dashboard now selects one currency at a time, and records with missing currency are not assumed to be SAR.
- The query cache is keyed by both the authenticated user and current organization; changing scope cannot retain another scope's result.

## Added operations center

- Current-month, current-year or all-period invoice activity through today.
- Outstanding customer and supplier invoice balances across all periods.
- Separate overdue and next-seven-day amounts, including today and the seventh day.
- Oldest overdue/upcoming invoices with direct document links, full totals, and explicit counts of missing due dates.
- Draft invoice counts and an oldest-first pending-approval list.
- Quick actions for sales, quotations, purchase scanning, receipts, payments and financial statements.
- Loading, empty, retry and invalid-data states.

## Limits and validation

These are operational indicators, not audited financial statements. Invoice activity includes VAT and excludes credit/debit notes; this is labelled beside the cards. Open invoice balances exclude unapplied payments/credits. They reflect the current settlement view, not a historical as-of balance; the activity-period filter does not filter them. Missing due dates are flagged rather than assigned an invented due date. No accounting records or approvals are changed by opening the dashboard.

`node --test tests/accounting/dashboard-summary.mjs` covers currency/status/date boundaries, partial settlement balances, totals above the visible list limit, overdue versus upcoming, missing/invalid data, more than 1,000 records, pagination failure and organization scope. `npx tsc --noEmit` passes. A production-user interactive walkthrough still requires a signed-in session; tests are not evidence of a completed production walkthrough.

The legacy dashboard P&L route now redirects to the canonical ledger-based income statement. The former cash-flow screen is now explicitly labelled as posted receipt/payment voucher movement, with scoped pagination, currency separation, period validation, and print/export blocking on errors. Expense invoices are excluded because their presence does not prove cash payment; manual journals, transfers and refunds are outside this voucher summary. It uses current voucher status rather than reconstructing historical state. Four additional tests cover these boundaries and 1,234 records.

The review identified that `DocumentForm.tsx` resolved existing documents only with `docs.find(id)` within a 500-document collection. The parallel financial review has now replaced this lookup with an organization-scoped direct-detail query and explicit loading/error states, so dashboard links to old invoices do not silently render new-draft defaults.

Synthetic visual QA rendered the real dashboard React component with the current production-build stylesheet (`styles-DUND5L4I.css`) and mocked organization/auth/query/router/Shell providers. Desktop 1440px and mobile 390px screenshots were visually inspected with long Arabic names and large amounts; no horizontal overflow was found (mobile document width 390px, overflow list empty). Artifacts are ignored under `tmp/review-ui-dashboard.html`, `tmp/review-ui-dashboard-desktop.png`, `tmp/review-ui-dashboard-mobile.png`, and `tmp/review-ui-dashboard-metrics.json`. This is component layout evidence, not an authenticated production workflow. The isolated fixture browser was closed after capture.

Remaining wider review targets include party/item report pagination and dashboard database-side aggregation for very large datasets. These changes do not claim complete ERP feature parity.
