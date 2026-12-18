import { it } from "@effect/vitest";
import { Effect } from "effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";
import { expect } from "vitest";

import { runMigrations } from "./Migrations.ts";
import * as NodeSqliteClient from "./NodeSqliteClient.ts";

const insertPairing = (sql: SqlClient.SqlClient, id: string, limit: number | null) => sql`
  INSERT INTO external_mcp_integrations (
    integration_id, name, client_kind, audience, credential_hash, capabilities_json,
    created_at, expires_at, rate_limit_per_minute, concurrency_limit
  ) VALUES (
    ${id}, 'Pairing', 'other', 'synara.external-mcp', ${`hash-${id}`},
    '["projects:read"]', '2026-10-09T00:00:00.000Z', '2027-10-09T00:00:00.000Z', 60, ${limit}
  )
`;

it.layer(NodeSqliteClient.layerMemory())("a database from the fork's pre-merge builds", (it) => {
  it.effect(
    "starts, re-runs from the reverted migration, and repairs a pairing with no limit",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* runMigrations({ toMigrationInclusive: 134 });
        // What the fork's build at 70e935129 left behind: the reverted migration's
        // column shape, its tracker row, and a pairing saved with no limit.
        yield* sql`
        ALTER TABLE external_mcp_integrations ADD COLUMN optional_concurrency_limit INTEGER
          CHECK (optional_concurrency_limit BETWEEN 1 AND 100)
      `;
        yield* sql`ALTER TABLE external_mcp_integrations DROP COLUMN concurrency_limit`;
        yield* sql`
        ALTER TABLE external_mcp_integrations
        RENAME COLUMN optional_concurrency_limit TO concurrency_limit
      `;
        yield* sql`
        INSERT INTO effect_sql_migrations (migration_id, name)
        VALUES (135, 'ExternalMcpOptionalConcurrency')
      `;
        yield* insertPairing(sql, "capped", 2);
        yield* insertPairing(sql, "unlimited", null);

        const executed = yield* runMigrations();
        expect(executed[0]?.[0]).toBe(135);
        expect(executed[0]?.[1]).not.toBe("ExternalMcpOptionalConcurrency");
        expect(
          yield* sql`
          SELECT integration_id, concurrency_limit FROM external_mcp_integrations
          ORDER BY integration_id
        `,
        ).toEqual([
          { integration_id: "capped", concurrency_limit: 2 },
          { integration_id: "unlimited", concurrency_limit: 100 },
        ]);
        expect(yield* runMigrations()).toEqual([]);
      }),
  );
});

it.layer(NodeSqliteClient.layerMemory())(
  "a database that never ran the reverted migration",
  (it) => {
    it.effect("is left alone", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* runMigrations();
        yield* insertPairing(sql, "capped", 2);
        expect(yield* runMigrations()).toEqual([]);
        expect(yield* sql`SELECT concurrency_limit FROM external_mcp_integrations`).toEqual([
          { concurrency_limit: 2 },
        ]);
      }),
    );
  },
);
