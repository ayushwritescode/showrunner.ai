// Looks through every file that belongs to this repository for keys and for traces of an organisation that uses it.
// Its own words (names, customers, account numbers) would themselves be such a trace, so they come from .private-words, which stays out of the repository. A * at the end stands for any ending.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
const FORMS: [string, RegExp][] = [
  ["a key", /\b(sk-ant-[\w-]{16,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|pk_\d+_[A-Z0-9]{20,}|sb(p|_secret|_publishable)_[A-Za-z0-9]{16,}|AKIA[A-Z0-9]{16}|xox[abp]-[\w-]{20,}|eyJ[\w-]{20,}\.[\w-]{20,}\.[\w-]{10,})/],
  ["a connection string", /\b(postgres(ql)?|mysql|mariadb|mssql|sqlserver|mongodb(\+srv)?|rediss?|amqps?):\/\/[^\s:@"'`]*:[^\s@"'`]+@(?!127\.0\.0\.1|localhost)[\w-]+\.[\w.-]+|\b(Server|Data Source)\s*=[^;"'\n]+;[^"'\n]*\b(Password|Pwd)\s*=\s*[^;"'\s]{4,}|\bAccountKey=[A-Za-z0-9+/=]{20,}/i],
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----\s*[A-Za-z0-9+/]{20}/],
  ["a number of a routine", /\btrig_01[A-Za-z0-9]{18,}/], ["a project at Supabase", /\b[a-z]{20}\.supabase\.co/], ["an AWS account", /\barn:aws:[a-z0-9-]+:[a-z0-9-]*:(?!123456789012|000000000000)\d{12}\b/],
  ["an e-mail address", /\b[\w.+-]+@(?!(\w+\.)*example\.\w+|\w+\.test\b|users\.noreply\.github\.com|anthropic\.com)[a-z0-9-]+\.(com|co|net|org|io|za|in|de|eu)\b/i], ["a private address", /\b(10|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(\.\d{1,3})?\b(?!-)/], ["the name of a server", /\b(EC2AMAZ|WIN|DESKTOP|LAPTOP)-[A-Z0-9]{7,11}\b|\bip(-\d{1,3}){4}\b|\bi-0[0-9a-f]{16}\b/], ["a folder of a person", /[A-Z]:[\\/]Users[\\/](?!you\b)\w+|\/home\/(?!user\b)\w+\/|\/Users\/\w+\//],
];
const own = existsSync(".private-words") ? readFileSync(".private-words", "utf8").split(/\r?\n/).map(w => w.trim()).filter(w => w && !w.startsWith("#")) : [];
if (own.length) FORMS.push(["a word of an organisation", new RegExp(`(?<![A-Za-z0-9])(${own.map(w => w.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*$/, "[a-z0-9]*")).join("|")})(?![a-z0-9])`, "i")]);
// Its own address on GitHub has to stand in the instructions, also when the name of its owner is one of those words.
const HERE = (() => { try { return /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\s*$/.exec(execFileSync("git", ["remote", "get-url", "origin"], { encoding: "utf8" }))?.[1]; } catch { return undefined; } })();
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { encoding: "utf8" }).split("\0").filter(f => f && existsSync(f)); let bad = 0;
for (const f of files) {
  if (/(^|\/)(\.env(?!\.example)|.*\.(pem|key|pfx|p12)$)/.test(f)) { bad++; console.log(`${f}: such a file does not belong here`); }
  if (/\.(png|gif|ico|woff2?)$/.test(f)) continue; const text = readFileSync(f, "utf8"), lines = (HERE ? text.replaceAll(HERE, "") : text).split("\n");
  // What was found is not repeated: this output may be kept somewhere.
  lines.forEach((l, i) => { for (const [what, form] of FORMS) if (!(f === "package-lock.json" && what !== "a key" && what !== "a word of an organisation") && form.test(l)) { bad++; console.log(`${f}:${i + 1}: ${what}`); } });
}
console.log(bad ? `NOT CLEAN: ${bad} places` : `Clean: ${files.length} files${own.length ? `, also checked for ${own.length} words of the organisation` : ". No .private-words here, so only the general forms were checked"}`); process.exitCode = bad ? 1 : 0;
