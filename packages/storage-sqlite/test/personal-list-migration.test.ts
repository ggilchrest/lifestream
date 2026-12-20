import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { Database } from "../src/database.ts";
import { loadMigrations, loadCoreMigrations, loadResearchMigrations, migrationDigest, type Migration } from "../src/migrations/index.ts";

const lists = loadMigrations().find(migration => migration.name === "personal_lists")!;

function fixture(t: TestContext, migrations: Migration[]) {
  const directory = mkdtempSync(join(tmpdir(), "personal-lists-upgrade-"));
  const path = join(directory, "state.sqlite");
  let database = new Database({ path, migrations });
  t.after(() => {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return {
    initial: database,
    reopen(migrations?: Migration[]) {
      database.close();
      database = new Database({ path, ...(migrations?{migrations}:{}) });
      return database;
    }
  };
}

test("adding lists preserves an unrelated migration at 69 and its stored rows", t => {
  const sql = "CREATE TABLE earlier_feature (value TEXT)";
  const earlier = { id: 69, name: "earlier_feature", sql, digest: migrationDigest(sql) };
  const store = fixture(t, [earlier]);
  const previous = store.initial.migrate();
  store.initial.exec("INSERT INTO earlier_feature VALUES ('kept')");

  const updated = store.reopen([earlier, lists]);
  const current = updated.migrate();
  assert.deepEqual(current.slice(0, 1), previous);
  assert.equal(current[1].id, 91);
  assert.equal(updated.connection.prepare("SELECT value FROM earlier_feature").get()!.value, "kept");
  updated.exec("INSERT INTO personal_lists (owner, name) VALUES ('test-owner', 'Shopping')");
  assert.deepEqual(updated.migrate(), current);
});

test("upgrading the lists preview preserves the original receipt and saved items", t => {
  const store = fixture(t, [{ ...lists, id: 69 }]);
  const [preview] = store.initial.migrate();
  store.initial.exec("INSERT INTO personal_lists (owner, name) VALUES ('test-owner', 'Shopping')");
  store.initial.exec("INSERT INTO personal_list_items (id, owner, list, title) VALUES ('item', 'test-owner', 'Shopping', 'Apples')");

  const updated = store.reopen([lists]);
  const expected = [{ ...preview, id: 91 }];
  assert.deepEqual(updated.migrate().map(row => ({ ...row })), expected);
  assert.equal(updated.connection.prepare("SELECT title FROM personal_list_items WHERE id = 'item'").get()!.title, "Apples");
  assert.deepEqual(updated.migrate().map(row => ({ ...row })), expected);
});

test("a Windows preview upgrades to the same lists migration fingerprint", t => {
  assert.ok(!lists.sql.includes("\r"));
  const sql = lists.sql.replace(/\n/g, "\r\n");
  const store = fixture(t, [{ ...lists, id: 69, sql, digest: migrationDigest(sql) }]);
  const [preview] = store.initial.migrate();
  const [upgraded] = store.reopen([lists]).migrate();
  assert.equal(upgraded.digest, lists.digest);
  assert.equal(upgraded.id, 91);
  assert.equal(upgraded.appliedAt, preview.appliedAt);
});

test("a different preview fingerprint leaves the migration ledger intact", t => {
  const sql = lists.sql + "\n-- different preview\n";
  const store = fixture(t, [{ ...lists, id: 69, sql, digest: migrationDigest(sql) }]);
  store.initial.migrate();

  const updated = store.reopen([lists]);
  assert.throws(() => updated.migrate(), /preview migration digest mismatch/);
  const rows = updated.connection.prepare("SELECT id, digest FROM schema_migrations ORDER BY id").all();
  assert.deepEqual(rows.map(row => [row.id, row.digest]), [[69, migrationDigest(sql)]]);
});


test("exact public 68+91 inventory with saved list and reminder upgrades to list-only default without losing rows",t=>{
 const legacy=[...loadCoreMigrations().filter(m=>m.id<=68),lists],store=fixture(t,legacy),before=store.initial.migrate();
 store.initial.exec("INSERT INTO personal_lists(owner,name) VALUES('synthetic-owner','Shopping')");
 store.initial.exec("INSERT INTO personal_list_items(id,owner,list,title,revision,trigger_kind,due_at,delivery,target_endpoint,eligible) VALUES('synthetic-reminder','synthetic-owner','Shopping','Apples',4,'time',12345,'pending','synthetic-endpoint',1)");
 const saved=store.initial.connection.prepare('SELECT * FROM personal_list_items').all();
 const updated=store.reopen();const ledger=updated.migrate();assert.deepEqual(ledger.filter(r=>before.some(b=>b.id===r.id)),before);assert.deepEqual(ledger.filter(r=>r.id>77).map(r=>r.id),[91,92,94,95]);assert.deepEqual(updated.connection.prepare('SELECT * FROM personal_list_items').all(),saved);assert.deepEqual(updated.connection.prepare('SELECT item,revision,owner,endpoint FROM reminder_targets').all().map(r=>({...r})),[{item:'synthetic-reminder',revision:4,owner:'synthetic-owner',endpoint:'synthetic-endpoint'}]);
 assert.equal(updated.connection.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='mobile_context_enrollments'").get()!.n,0);
 assert.equal(updated.connection.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='research_sources'").get()!.n,0);
 updated.exec("UPDATE personal_list_items SET title='Pears',revision=5 WHERE id='synthetic-reminder'");const restarted=store.reopen();assert.deepEqual(restarted.migrate(),ledger);assert.equal(restarted.connection.prepare('SELECT title FROM personal_list_items').get()!.title,'Pears');assert.equal(restarted.connection.prepare('SELECT count(*) AS n FROM reminder_targets').get()!.n,1);
});

test('public default refuses foreign and altered inventories without rewriting prior receipts',t=>{
 for(const id of [83,91]){
  const plan=id===91?[{...lists,digest:migrationDigest(lists.sql+'\n-- altered'),sql:lists.sql+'\n-- altered'}]:[{id,name:'foreign_fixture',sql:'CREATE TABLE synthetic_foreign(value TEXT)',digest:migrationDigest('CREATE TABLE synthetic_foreign(value TEXT)')}];
  const store=fixture(t,plan),before=store.initial.migrate(),updated=store.reopen();assert.throws(()=>updated.migrate(),/inventory mismatch|digest mismatch/);assert.deepEqual(updated.connection.prepare('SELECT id,name,digest,applied_at AS appliedAt FROM schema_migrations ORDER BY id').all().map(r=>({...r})),before.map(r=>({...r})));
 }
});

test('fresh public default and explicit core/research plans remain distinct',()=>{
 const core=loadCoreMigrations(),defaultPlan=loadMigrations();assert.deepEqual(defaultPlan.filter(m=>m.id<=77),core);assert.deepEqual(defaultPlan.filter(m=>m.id>77).map(m=>m.id),[91,92,94,95]);assert.deepEqual(loadResearchMigrations().filter(m=>m.id>77).map(m=>m.id),[96]);const db=new Database({path:':memory:'});try{assert.deepEqual(db.migrate().map(m=>m.id),defaultPlan.map(m=>m.id));assert.equal(db.connection.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='personal_lists'").get()!.n,1);}finally{db.close();}
});
