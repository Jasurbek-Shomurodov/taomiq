// Loads the kitchen PDF menu (TAOMIQ_Kitchen.pdf, 14 Dec 2026) into the database through public.import_kitchen_menu
// (migration 0051). docs/plans/kitchen-pdf-menu.md.
//
//   node scripts/kitchen-menu/import.mjs            dry run: every step runs, the summary is printed, nothing is kept
//   node scripts/kitchen-menu/import.mjs --write    the real import, in one transaction (re-runnable)
//
// Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY from the environment or .env.local (npm run env:pull). The key
// is never printed. payload.json is built by build_payload.py from menu.json (parse.py) and kitchen-pdf.txt.
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!match || process.env[match[1]]) continue;
    process.env[match[1]] = match[2].replace(/^"(.*)"$/, "$1");
  }
}
loadEnvFile(join(root, ".env.local"));

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY are needed (npm run env:pull).");
  process.exit(1);
}

const write = process.argv.includes("--write");
const payload = JSON.parse(readFileSync(join(here, "payload.json"), "utf8"));
console.log(`${write ? "IMPORT" : "DRY RUN"} into ${new URL(url).host}`);

const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const { data, error } = await supabase.rpc("import_kitchen_menu", { p_payload: payload, p_dry_run: !write });
if (error) {
  console.error("failed:", error.message, error.details ?? "");
  process.exit(1);
}
console.log(JSON.stringify(data, null, 2));
