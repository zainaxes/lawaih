#!/usr/bin/env node
/**
 * Lawaih Tadabbur — Unified R2 -> Cloudflare D1 + Vectorize Bulk Sync Script
 * ===========================================================================
 * Reads `hadith/v1/manifests/hadith_registry.json` from your local R2 mirror
 * (after Pass 2/2 verification), re-verifies every pack's SHA-256 against its
 * audit receipt, confirms ZERO banned graders exist, and generates:
 *   1. Batched SQL files for `wrangler d1 execute lawaih-tadabbur-db --remote`
 *   2. Multilingual embedding batch JSONL ready for Workers AI `@cf/baai/bge-m3`
 *      -> Cloudflare Vectorize (`tadabbur-hadith-vec`).
 *
 * Usage:
 *   node scripts/hadith/sync_r2_to_d1_vectorize.mjs --work-dir ./r2_build --out-dir ./d1_sync_out
 *   # Optional direct D1 push via wrangler:
 *   node scripts/hadith/sync_r2_to_d1_vectorize.mjs --work-dir ./r2_build --out-dir ./d1_sync_out --apply-d1
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const BANNED_GRADERS = new Set([
  "al-albani",
  "nasiruddin al-albani",
  "zubair ali zai",
  "zubair `aliza'i",
  "hafiz zubair ali zai",
  "salim al-hilali",
  "saleem al-hilali",
]);

function sqlEscape(val) {
  if (val === null || val === undefined) return "NULL";
  return `'${String(val).replace(/'/g, "''")}'`;
}

function sqlIntOrNull(val) {
  if (val === null || val === undefined || val === "") return "NULL";
  const num = Number(val);
  return Number.isInteger(num) ? String(num) : "NULL";
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function parseArgs(argv) {
  const args = {
    workDir: "./r2_build",
    outDir: "./d1_sync_out",
    dbName: "lawaih-tadabbur-db",
    applyD1: false,
    batchSize: 250,
  };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--work-dir") args.workDir = argv[++i];
    else if (argv[i] === "--out-dir") args.outDir = argv[++i];
    else if (argv[i] === "--db-name") args.dbName = argv[++i];
    else if (argv[i] === "--batch-size") args.batchSize = Math.max(1, Number(argv[++i]) || 250);
    else if (argv[i] === "--apply-d1") args.applyD1 = true;
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv);
  const workDir = path.resolve(args.workDir);
  const outDir = path.resolve(args.outDir);
  const sqlDir = path.join(outDir, "sql_batches");
  fs.mkdirSync(sqlDir, { recursive: true });

  const registryPath = path.join(workDir, "hadith/v1/manifests/hadith_registry.json");
  if (!fs.existsSync(registryPath)) {
    console.error(`Missing hadith_registry.json at ${registryPath}`);
    process.exit(1);
  }

  const registry = JSON.parse(fs.readFileSync(registryPath, "utf-8"));
  const vecStream = fs.createWriteStream(path.join(outDir, "vectorize_bge_m3_queue.jsonl"), { encoding: "utf-8" });

  let totalIndexed = 0;
  let batchFileCounter = 0;

  console.log(`=== VERIFYING & GENERATING D1 + VECTORIZE SYNC FOR ${registry.editions.length} EDITIONS ===`);

  for (const ed of registry.editions) {
    // Hard Gate: Refuse anything without audit_pass === "2/2"
    if (ed.audit_pass !== "2/2") {
      throw new Error(`REFUSED: Edition ${ed.edition_id} has audit_pass='${ed.audit_pass}' (must be '2/2').`);
    }

    const packPath = path.join(workDir, ed.r2_pack_key);
    const auditPath = path.join(workDir, ed.r2_audit_key);
    if (!fs.existsSync(packPath) || !fs.existsSync(auditPath)) {
      throw new Error(`REFUSED: Missing local R2 pack or audit receipt for ${ed.edition_id}`);
    }

    const actualSha = sha256File(packPath);
    const audit = JSON.parse(fs.readFileSync(auditPath, "utf-8"));
    if (actualSha !== ed.sha256 || actualSha !== audit.sha256) {
      throw new Error(`SHA-256 MISMATCH for ${ed.edition_id}: file=${actualSha}, registry=${ed.sha256}`);
    }

    const pack = JSON.parse(fs.readFileSync(packPath, "utf-8"));
    const hadiths = pack.hadiths || [];

    // Final Zero-Leak Grader Audit before emitting D1 SQL
    for (const h of hadiths) {
      for (const g of h.grades || []) {
        if (BANNED_GRADERS.has(String(g.name || "").trim().toLowerCase())) {
          throw new Error(`CRITICAL GRADER LEAK in ${ed.edition_id} (${h.canonical_id}): ${g.name}`);
        }
      }
    }

    // Emit edition upsert + audit log row
    const headerSql = [
      `INSERT OR REPLACE INTO hadith_editions (edition_id, book_slug, lang, title_native, title_en, translator, publisher, aqeedah_school, r2_pack_key, r2_audit_key, total_records, non_empty_records, audit_pass, sha256, verified_at) VALUES (${sqlEscape(ed.edition_id)}, ${sqlEscape(ed.book_slug)}, ${sqlEscape(ed.lang)}, ${sqlEscape(ed.title_native)}, ${sqlEscape(ed.title_en)}, ${sqlEscape(ed.translator)}, ${sqlEscape(ed.publisher)}, ${sqlEscape(ed.aqeedah_school)}, ${sqlEscape(ed.r2_pack_key)}, ${sqlEscape(ed.r2_audit_key)}, ${Number(pack.total_records || hadiths.length)}, ${hadiths.length}, '2/2', ${sqlEscape(actualSha)}, ${sqlEscape(ed.verified_at)});`,
      `INSERT INTO hadith_audit_log (edition_id, pass_stage, status, banned_graders_found, banned_graders_wiped, sentinel_check_json, sha256, notes) VALUES (${sqlEscape(ed.edition_id)}, 'PASS_2_PRE_LIVE', 'PASSED', ${Number(audit.banned_graders_wiped || 0)}, ${Number(audit.banned_graders_wiped || 0)}, '{"verified":true}', ${sqlEscape(actualSha)}, 'Synced from R2 ltadabbur-storage');`,
    ];

    for (let offset = 0; offset < hadiths.length; offset += args.batchSize) {
      const slice = hadiths.slice(offset, offset + args.batchSize);
      const stmts = offset === 0 ? [...headerSql] : [];

      for (const h of slice) {
        stmts.push(
          `INSERT OR REPLACE INTO hadith_translations (canonical_id, book_slug, hadith_number, edition_id, lang, chapter_id, chapter_title, narrator, text_display, text_search, sunni_grades_json, edition_local_num, pdf_r2_key, pdf_page_index) VALUES (${sqlEscape(h.canonical_id)}, ${sqlEscape(ed.book_slug)}, ${sqlEscape(h.hadith_number || h.edition_local_num || "")}, ${sqlEscape(ed.edition_id)}, ${sqlEscape(ed.lang)}, ${sqlIntOrNull(h.chapter_id)}, ${sqlEscape(h.chapter_title || null)}, ${sqlEscape(h.narrator || null)}, ${sqlEscape(h.text_display)}, ${sqlEscape(h.text_search || h.text_display)}, ${sqlEscape(JSON.stringify(h.grades || []))}, ${sqlEscape(h.edition_local_num || null)}, ${sqlEscape(h.pdf_r2_key || null)}, ${sqlIntOrNull(h.pdf_page_index)});`
        );

        vecStream.write(
          JSON.stringify({
            id: `${ed.edition_id}::${h.canonical_id}`,
            text: String(h.text_display).slice(0, 1500),
            metadata: {
              canonical_id: h.canonical_id,
              book_slug: ed.book_slug,
              lang: ed.lang,
              edition_id: ed.edition_id,
            },
          }) + "\n"
        );
      }

      batchFileCounter++;
      const batchPath = path.join(sqlDir, `batch_${String(batchFileCounter).padStart(4, "0")}_${ed.edition_id}.sql`);
      fs.writeFileSync(batchPath, stmts.join("\n") + "\n", "utf-8");

      if (args.applyD1) {
        execFileSync("npx", ["--yes", "wrangler@latest", "d1", "execute", args.dbName, "--remote", "--file", batchPath], { stdio: "inherit" });
      }
    }

    totalIndexed += hadiths.length;
    console.log(`  [VERIFIED SHA & 0 LEAKS] ${ed.edition_id.padEnd(20)} | rows=${String(hadiths.length).padStart(5)} | sha256=${actualSha.slice(0, 12)}...`);
  }

  vecStream.end();
  console.log(`\nSync package ready: ${batchFileCounter} D1 SQL batches + vectorize_bge_m3_queue.jsonl (${totalIndexed} total rows).`);
}

main();
