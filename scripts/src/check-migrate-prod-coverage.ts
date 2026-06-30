/**
 * Schema drift detector: ensures every column defined in lib/db/src/schema/*.ts
 * is also present in scripts/src/migrate-prod.ts (or the original baseline SQL).
 *
 * Run standalone:
 *   pnpm --filter @workspace/scripts run check-migrate-prod-coverage
 *
 * This is a pure static-analysis tool — it reads files as text and uses regex.
 * No database connection is required.
 *
 * Exit 0 → all schema columns are covered.
 * Exit 1 → one or more columns are missing; details printed to stderr.
 *
 * HOW IT WORKS
 * ─────────────
 * 1. Read every schema .ts file and extract (table_db_name, column_db_name)
 *    pairs by finding all column-builder calls: text("col"), integer("col"), …
 *
 * 2. Build a "covered" set from two SQL sources:
 *    a. lib/db/drizzle/0000_baseline_tables.sql  — original push-provisioned tables
 *    b. scripts/src/migrate-prod.ts              — hand-maintained idempotent migrations
 *    From each source, collect columns mentioned in:
 *      • CREATE TABLE [IF NOT EXISTS] "table" (…)  blocks
 *      • ALTER TABLE "table" ADD COLUMN [IF NOT EXISTS] "col"  statements
 *
 * 3. Any schema column not present in the covered set is reported as missing.
 *    The check only flags columns for tables that appear SOMEWHERE in the
 *    covered sources — brand-new tables that haven't been added to migrate-prod
 *    at all are also flagged (the column set for that table would be empty in
 *    coverage, so every column is missing).
 *
 * WHEN A NEW COLUMN IS ADDED
 * ──────────────────────────
 * After adding a column to a schema file AND creating a drizzle migration file,
 * add a corresponding ALTER TABLE … ADD COLUMN IF NOT EXISTS line to
 * scripts/src/migrate-prod.ts. This script will then pass again.
 */

import { readFileSync, readdirSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── Paths ─────────────────────────────────────────────────────────────────────

const REPO_ROOT = join(__dirname, "..", "..");
const SCHEMA_DIR = join(REPO_ROOT, "lib", "db", "src", "schema");
const MIGRATE_PROD = join(REPO_ROOT, "scripts", "src", "migrate-prod.ts");
const BASELINE_SQL = join(
  REPO_ROOT,
  "lib",
  "db",
  "drizzle",
  "0000_baseline_tables.sql",
);

// ── Schema column extraction ──────────────────────────────────────────────────

/**
 * Column-builder function names used by drizzle-orm/pg-core.
 * These are the only tokens we match to identify column definitions —
 * index(), primaryKey(), unique() etc. are intentionally omitted.
 */
const COLUMN_BUILDERS = [
  "serial",
  "bigserial",
  "text",
  "varchar",
  "char",
  "integer",
  "bigint",
  "smallint",
  "doublePrecision",
  "real",
  "numeric",
  "boolean",
  "date",
  "timestamp",
  "timestamptz",
  "jsonb",
  "json",
  "uuid",
].join("|");

const COLUMN_BUILDER_RE = new RegExp(
  `(?:${COLUMN_BUILDERS})\\s*\\(\\s*"([^"]+)"`,
  "g",
);

const PGNAME_RE = /pgTable\s*\(\s*"([^"]+)"/;

interface SchemaColumn {
  table: string;
  column: string;
  file: string;
}

function extractSchemaColumns(): SchemaColumn[] {
  const files = readdirSync(SCHEMA_DIR).filter(
    (f) => f.endsWith(".ts") && f !== "index.ts",
  );

  const result: SchemaColumn[] = [];

  for (const file of files) {
    const src = readFileSync(join(SCHEMA_DIR, file), "utf8");

    // Find every pgTable("tablename", ...) call in the file.
    // A single file may define multiple tables.
    const tableMatches = [...src.matchAll(/pgTable\s*\(\s*"([^"]+)"/g)];
    if (tableMatches.length === 0) continue;

    // For each table definition we extract its columns by slicing the source
    // from the pgTable call to the next pgTable call (or end of file).
    for (let i = 0; i < tableMatches.length; i++) {
      const match = tableMatches[i];
      const tableName = match[1];
      const start = match.index ?? 0;
      const end =
        i + 1 < tableMatches.length ? (tableMatches[i + 1].index ?? src.length) : src.length;
      const block = src.slice(start, end);

      COLUMN_BUILDER_RE.lastIndex = 0;
      let colMatch: RegExpExecArray | null;
      while ((colMatch = COLUMN_BUILDER_RE.exec(block)) !== null) {
        result.push({ table: tableName, column: colMatch[1], file });
      }
    }
  }

  return result;
}

// ── Coverage extraction from SQL/TS source text ───────────────────────────────

type CoveredSet = Map<string, Set<string>>; // table → Set<column>

/**
 * Parse a SQL or TypeScript source string and extract covered table+column pairs.
 *
 * Handles:
 *   • CREATE TABLE [IF NOT EXISTS] "table" ( "col" type … )
 *   • ALTER TABLE "table" ADD COLUMN [IF NOT EXISTS] "col"
 */
function extractCoverage(src: string): CoveredSet {
  const covered: CoveredSet = new Map();

  function addCol(table: string, col: string) {
    if (!covered.has(table)) covered.set(table, new Set());
    covered.get(table)!.add(col);
  }

  // ── CREATE TABLE blocks ───────────────────────────────────────────────────
  // Match: CREATE TABLE [IF NOT EXISTS] "tablename" ( ... )
  // We grab everything up to the matching closing paren at depth 0.
  const createRe =
    /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"([^"]+)"\s*\(/gi;
  let m: RegExpExecArray | null;

  while ((m = createRe.exec(src)) !== null) {
    const tableName = m[1];
    const blockStart = m.index + m[0].length;

    // Walk forward to find the matching closing paren
    let depth = 1;
    let pos = blockStart;
    while (pos < src.length && depth > 0) {
      if (src[pos] === "(") depth++;
      else if (src[pos] === ")") depth--;
      pos++;
    }
    const block = src.slice(blockStart, pos - 1);

    // Each column definition line starts with a quoted name then a SQL type.
    // CONSTRAINT / INDEX lines also start with keywords, not a quote — skip them.
    const colLineRe =
      /"([^"]+)"\s+(?:serial|bigserial|text|varchar|char|integer|bigint|smallint|double\s+precision|real|numeric|boolean|date|timestamp|jsonb|json|uuid)/gi;
    let cl: RegExpExecArray | null;
    while ((cl = colLineRe.exec(block)) !== null) {
      addCol(tableName, cl[1]);
    }
  }

  // ── ALTER TABLE ADD COLUMN statements ─────────────────────────────────────
  const alterRe =
    /ALTER\s+TABLE\s+"([^"]+)"\s+ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?"([^"]+)"/gi;
  while ((m = alterRe.exec(src)) !== null) {
    addCol(m[1], m[2]);
  }

  return covered;
}

function mergeCoverage(a: CoveredSet, b: CoveredSet): CoveredSet {
  const merged = new Map(a);
  for (const [table, cols] of b) {
    if (!merged.has(table)) {
      merged.set(table, new Set(cols));
    } else {
      for (const c of cols) merged.get(table)!.add(c);
    }
  }
  return merged;
}

// ── Core check (importable) ───────────────────────────────────────────────────

/**
 * Run the coverage check and return a summary.
 * Throws an Error (with a human-readable message) if any schema columns are
 * missing from migrate-prod.ts or the baseline SQL.
 *
 * This function does NOT call process.exit() — callers decide how to handle
 * the result.  The standalone CLI entry-point below wraps it with exit codes.
 */
export function checkMigrateProdCoverage(): void {
  console.log("\n══════════════════════════════════════════════════");
  console.log("  migrate-prod coverage check");
  console.log("══════════════════════════════════════════════════\n");

  // 1. Extract all schema columns from Drizzle TS schema files
  const schemaColumns = extractSchemaColumns();
  console.log(`  Schema: ${schemaColumns.length} columns across all tables\n`);

  // 2. Build covered set from baseline SQL + migrate-prod.ts
  const baselineSrc = readFileSync(BASELINE_SQL, "utf8");
  const migrateProdSrc = readFileSync(MIGRATE_PROD, "utf8");

  const baselineCoverage = extractCoverage(baselineSrc);
  const migrateProdCoverage = extractCoverage(migrateProdSrc);
  const covered = mergeCoverage(baselineCoverage, migrateProdCoverage);

  // 3. Find schema columns NOT in the covered set
  const missing: SchemaColumn[] = [];

  for (const sc of schemaColumns) {
    const tableCols = covered.get(sc.table);
    if (!tableCols || !tableCols.has(sc.column)) {
      missing.push(sc);
    }
  }

  // 4. Report
  if (missing.length === 0) {
    console.log("  ✅ All schema columns are covered by migrate-prod.ts or the baseline.\n");
    return;
  }

  console.error("  ❌ The following schema columns are NOT covered by migrate-prod.ts or the baseline SQL:\n");

  // Group by table for readability
  const byTable = new Map<string, SchemaColumn[]>();
  for (const sc of missing) {
    if (!byTable.has(sc.table)) byTable.set(sc.table, []);
    byTable.get(sc.table)!.push(sc);
  }

  let report = "";
  for (const [table, cols] of byTable) {
    const files = [...new Set(cols.map((c) => c.file))].join(", ");
    console.error(`  Table: "${table}" (${files})`);
    report += `\n  Table: "${table}" (${files})\n`;
    for (const c of cols) {
      console.error(`    • "${c.column}"`);
      report += `    • "${c.column}"\n`;
    }
    console.error();
  }

  const fix =
    "  Fix: add ALTER TABLE \"<table>\" ADD COLUMN IF NOT EXISTS \"<col>\" …\n" +
    "       to scripts/src/migrate-prod.ts for each missing column.\n";
  console.error(fix);

  throw new Error(
    `migrate-prod coverage check FAILED — ${missing.length} column(s) missing from migrate-prod.ts or baseline SQL:${report}\n${fix}`,
  );
}

// ── Standalone CLI entry-point ────────────────────────────────────────────────

function main() {
  try {
    checkMigrateProdCoverage();
    process.exit(0);
  } catch (err) {
    process.exit(1);
  }
}

// Only run when invoked directly (not when imported as a module).
// ESM equivalent of CommonJS `if (require.main === module)`.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
