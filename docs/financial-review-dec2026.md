# Financial report review — December 2026

## Confirmed defects corrected

- The four core financial reports relied on a collection limited to 1,000 journal headers, included drafts, and relied on embedded journal lines. They now load accounts, posted/reversed headers and lines independently in ordered 500-row pages. Every request has an organization filter and returned organization IDs are checked. Any page failure or repeated row aborts the read.
- Negative account balances were clamped to zero in profit and loss and the balance sheet. Contra balances and reversals now retain their sign; cost of sales, other income and other expense use the explicit database account type rather than account-name guesses.
- The balance sheet omitted income not yet closed into equity. It now includes the remaining balances in income and expense accounts once, and shows the accounting-equation difference.
- General ledger opening balances ignored all activity before the selected start date. They now include that activity and show deterministic running balances. CSV export includes the account, organization, currency and period.
- Trial balance now has period selection and separate opening, period movement and closing debit/credit columns. The balance sheet has an as-of selector. Printed report content includes the organization and period.
- Missing accounts, malformed amounts/dates, unbalanced or incomplete journals, opening imbalances and activity/openings on header accounts are shown explicitly. Failed, refreshing or unresolved reports cannot be printed/exported as complete.

## Conventions and limitations

- These reports read journal debit/credit **base amounts**; they do not recompute exchange rates from documents or alter accounting records.
- The existing chart has one undated `opening_balance` field. Positive values use the account's normal side (credit for liabilities/equity/income, debit for assets/expenses), matching the previous balance-sheet convention. The UI now discloses this convention. Historical reports cannot determine when an undated opening balance became effective; the accountant must validate imported openings and avoid duplicating them in an opening journal.
- `reversed` original journals stay in the ledger; their separate reversing journal affects its own date. Removing the original would corrupt earlier-period balances.
- “Unclosed earnings” means all income/expense balances still on those accounts as of the report date, not just the current fiscal year's profit.
- The profit-and-loss statement follows posted account movements, including manual closing journals. There is no reliable dedicated closing-entry marker in the existing schema. An adjusted pre-closing fiscal-year statement needs an explicit closing workflow in a later phase.
- Reads use multiple authenticated requests rather than a database transaction snapshot. Repeated IDs and header/line discrepancies fail visibly, but concurrent posting may require refreshing for a stable cut-off. Very large ledgers would benefit from database-side report aggregation/snapshots.
- Report-level validation is not a financial audit or a certification of stored source documents. No business records or database policies were changed by this work.

## Validation

`node --test tests/accounting/financial-reports.mjs`: seven behavioral tests against the actual TypeScript module cover signed returns/contra balances, prior-period opening activity, draft and future exclusion, reversed originals and dated reversals, closing-to-equity double-count prevention, explicit account classification, invalid periods, incomplete journals, pagination beyond 1,000 records, failed/repeated pages, and tenant scope/foreign-response rejection.

`npx tsc --noEmit` passed on the integrated working tree. Deployment and authenticated visual verification are separate release checks managed by the parent task.

## Direct document editor follow-up

The existing edit page searched only the 500-document list. For an older route ID, it rendered an empty form and saving could fall through to a new-document insert. The editor now reads the exact document by organization, ID and allowed kind, reads every line separately in 500-row pages, and directly reads the referenced party even when it is outside the party list. Loading/error/not-found states expose no editable form. Switching account, organization, collection or document remounts the form, so prior local field values cannot carry over. In-flight save completion does not navigate after unmount, and asynchronous print preparation rechecks that the form is active before printing.

A separate save-target guard rejects missing or mismatched edit IDs instead of treating them as creation. Canonical document/party database fields now take precedence over similarly named metadata fields, including IDs, posted status, tax number and line values. Extension fields such as supply date are retained.

`node --test tests/accounting/document-editor.mjs`: four tests pass, covering direct route lookups with 1,102 lines, parent/child/party organization filters, failure and row-cap rejection, edit-vs-create guarding, and execution of the actual collection mappers against conflicting metadata. No general collection limits were expanded. The legacy document update path still performs header and line replacement in separate requests; atomic document editing remains a separate database-level improvement.
