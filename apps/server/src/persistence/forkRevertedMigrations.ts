// FILE: forkRevertedMigrations.ts
// Purpose: keeps databases written by this fork's earlier builds readable after
//          an upstream merge. Fork-owned; upstream has no such file.
//
// The fork branched from upstream 70e935129, which carried migration
// `[135, "ExternalMcpOptionalConcurrency"]`. Upstream reverted it the same day
// (f403a421e) and from v1.0.4 registers a different migration at 135.
//
// - Tracker: upstream treats a name it does not know at a known ID as a foreign
//   import and refuses to start without a per-database consent token. This is
//   not foreign: `FORK_RETIRED_MIGRATION_IDENTITIES` feeds
//   `planMigrationLineageAliasRepairs`, which drops the row so the migration
//   upstream registers at 135 runs (it is idempotent). Before v1.0.4 upstream
//   has no 135, and the database simply returns to 134.
// - Schema and data: the reverted migration made
//   `external_mcp_integrations.concurrency_limit` nullable, and a fork build let
//   a pairing store NULL for "no limit". Upstream reads that column as a
//   required integer again. A nullable column is harmless; a NULL is not.

import { Effect } from "effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

/** Tracker rows written by this fork's builds for migrations upstream no longer has. */
export const FORK_RETIRED_MIGRATION_IDENTITIES: readonly {
  readonly id: number;
  readonly name: string;
}[] = [{ id: 135, name: "ExternalMcpOptionalConcurrency" }];

/** The widest cap the column's CHECK allows, the closest value to "no limit". */
export const REVERTED_OPTIONAL_CONCURRENCY_FALLBACK = 100;

/**
 * Gives every pairing left without a limit the widest one. Idempotent, and a
 * no-op on a database that never ran the reverted migration (the column is
 * NOT NULL there) or has no external MCP table yet.
 */
export const repairRevertedOptionalMcpConcurrency = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const columns = yield* sql<{ readonly required: number }>`
    SELECT "notnull" AS required FROM pragma_table_info('external_mcp_integrations')
    WHERE name = 'concurrency_limit'
  `;
  if (columns[0]?.required !== 0) return;
  yield* sql`
    UPDATE external_mcp_integrations
    SET concurrency_limit = ${REVERTED_OPTIONAL_CONCURRENCY_FALLBACK}
    WHERE concurrency_limit IS NULL
  `;
});
