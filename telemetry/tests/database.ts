// An empty Postgres with all migrations, for tests.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
// FACTORY_TEST_DB names an empty throw-away database, for a build server. Otherwise one is started here and removed afterwards.
let database = process.env.FACTORY_TEST_DB ?? "";
let stop = async () => {};
// What the database itself said last. Shown only when a connection broke, so that the cause can be seen.
const said: string[] = [], note = (x: unknown) => { said.push(String(x).trim()); said.splice(0, said.length - 15); };
async function startOwn() {
  const dir = mkdtempSync(join(tmpdir(), "factory-pg-"));
  const port = await new Promise<number>(done => { const s = createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as AddressInfo).port; s.close(() => done(p)); }); });
  const server = new EmbeddedPostgres({ databaseDir: dir, user: "postgres", password: "test-only", port, persistent: true, createPostgresUser: process.getuid?.() === 0, /* Postgres refuses to run as root, as in a cloud session: its folder then goes to a user of its own */ initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: note, onError: note });
  // Windows may hold the files for a moment longer; what is left behind is only an empty test database.
  // The package kills the server, which can leave a child behind that keeps this program waiting. The database's own command stops all of it.
  const command = join(process.cwd(), "node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe");
  stop = async () => { if (existsSync(command)) spawnSync(command, ["stop", "-D", dir, "-m", "fast", "-w", "-t", "20"], { stdio: "ignore" }); else await server.stop(); try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { console.log(`Left behind: ${dir}`); } };
  await server.initialise(); await server.start();
  database = `postgres://postgres:test-only@127.0.0.1:${port}/postgres`;
}
export async function openDatabase() {
  if (!database) await startOwn();
  const pool = new pg.Pool({ connectionString: database, max: 12 }); let told = false; pool.on("error", e => { if (!told) { told = true; setTimeout(() => console.log(`The test database dropped a connection: ${e.message}\n${said.join("\n")}`), 500).unref(); } });
  await pool.query(read("stand-in.sql"));
  const m = new URL("../supabase/migrations/", import.meta.url);
  for (const f of readdirSync(m).sort()) await pool.query(readFileSync(new URL(f, m), "utf8"));
  return { pool, stop };
}
