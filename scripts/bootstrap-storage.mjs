// Run on the application host with Node --env-file=.env. The secret stays in
// process memory, never in shell arguments, stdout, or the deploy status file.
const secret = process.env.CRON_HOOK_SECRET;
if (!secret) {
  console.error("Storage bootstrap skipped: CRON_HOOK_SECRET is not configured.");
  process.exitCode = 1;
} else {
  try {
    const response = await fetch("http://127.0.0.1:3001/api/public/ensure-storage", {
      method: "POST",
      headers: { "x-cron-secret": secret },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error("bootstrap_failed");
    const result = await response.json();
    if (result.ok !== true) throw new Error("bootstrap_failed");
    console.log("Storage bootstrap completed.");
  } catch {
    console.error("Storage bootstrap failed; inspect private server diagnostics.");
    process.exitCode = 1;
  }
}
