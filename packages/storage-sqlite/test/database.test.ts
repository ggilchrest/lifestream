import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import { Database } from "../src/database.ts";
import { loadDiscoveryMigrations, loadMessageReactionMigrations, loadMigrations, loadResearchMigrations } from "../src/migrations/index.ts";
import { loadCalendarBasicMigrations } from "../src/mobile-calendar-migrations.ts";

test("migration assets load from an installed path containing spaces and URL-reserved characters", async t => {
  const directory=mkdtempSync(join(tmpdir(),"lifestream install % # ü "));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  cpSync(new URL('../package.json', import.meta.url), join(directory, 'package.json'));
  cpSync(new URL('../dist/', import.meta.url), join(directory, 'dist'), { recursive: true });
  symlinkSync(fileURLToPath(new URL('../node_modules/', import.meta.url)), join(directory, 'node_modules'), 'junction');

  const installed = await import(pathToFileURL(join(directory, 'dist/index.js')).href);
  const identity = (migrations: ReturnType<typeof loadMigrations>) =>
    migrations.map(({ id, name, digest }) => ({ id, name, digest }));
  const ordinary = installed.loadMigrations();
  assert.deepEqual(identity(ordinary), identity(loadMigrations()));
  assert.ok(!ordinary.some(({ id }: { id: number }) => id === 97 || id === 98));

  const selected = installed.loadDiscoveryMigrations(
    installed.loadMessageReactionMigrations(
      installed.loadResearchMigrations(installed.loadCalendarBasicMigrations(true, true, true)), true));
  const sourceSelection = loadDiscoveryMigrations(
    loadMessageReactionMigrations(loadResearchMigrations(loadCalendarBasicMigrations(true, true, true)), true));
  assert.deepEqual(identity(selected), identity(sourceSelection));
  assert.deepEqual(selected.slice(-2).map(({ id }: { id: number }) => id), [97, 98]);

  for (const [name, migrations] of [['ordinary', ordinary], ['selected', selected]] as const) {
    const database = new installed.Database({
      path: join(directory, name + '.sqlite'), migrations, strictMigrationInventory: true,
    });
    try {
      assert.deepEqual(identity(database.migrate()), identity(migrations));
    } finally {
      database.close();
    }
  }
});

test("SQLite database migrates, persists, and rejects changed history", () => {
  const directory = mkdtempSync(join(tmpdir(), "lifestream-sqlite-")); const path = join(directory, "state.db");
  const first = new Database({ path }); assert.equal(first.connection.prepare("PRAGMA journal_mode").get()?.journal_mode, "wal");
  assert.equal(first.migrate().length, loadMigrations().length); assert.equal(first.migrate().length, loadMigrations().length);
  assert.ok(first.connection.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'capability_snapshots'").get()); first.close();
  const second = new Database({ path }); assert.equal(second.migrate().length, loadMigrations().length); second.close();
  const changed = new Database({ path, migrations: [{ id: 1, name: "initial", sql: "SELECT 1", digest: "changed" }] });
  assert.throws(() => changed.migrate(), /digest mismatch/); changed.close(); rmSync(directory, { recursive: true, force: true });
});

test("transaction rolls back on failure", () => {
  const database = new Database({ path: ":memory:" }); database.migrate(); database.exec("CREATE TABLE sample (value TEXT NOT NULL)");
  assert.throws(() => database.transaction((tx) => { tx.run("INSERT INTO sample VALUES (?)", "discarded"); throw new Error("stop"); }), /stop/);
  assert.deepEqual(database.connection.prepare("SELECT * FROM sample").all(), []); database.close();
});

test("legacy sparse migration ledger upgrades without rewriting existing data", () => {
  const directory = mkdtempSync(join(tmpdir(), "lifestream-sparse-")); const path = join(directory, "state.db");
  const seed = new Database({ path, migrations: loadMigrations().filter(m => m.id < 40) });
  seed.connection.exec("CREATE TABLE preserved (value TEXT NOT NULL)");
  seed.connection.prepare("INSERT INTO preserved VALUES (?)").run("keep-me");
  const migration = seed.migrate()[0];
  seed.connection.exec("DELETE FROM schema_migrations WHERE id > 1");
  seed.close();
  const upgraded = new Database({ path }); const records = upgraded.migrate();
  assert.equal(records.length, loadMigrations().length); assert.equal(records[0]?.id, migration?.id);
  assert.deepEqual(upgraded.connection.prepare("SELECT value FROM preserved").all().map((row) => ({ ...row })), [{ value: "keep-me" }]);
  upgraded.close(); rmSync(directory, { recursive: true, force: true });
});
