// Machine-wide, first-come-first-served lock for anything that measures on this machine's screen.
//
// The lock itself is still the single file `$TMPDIR/synara-perf-compare.lock` (created with O_EXCL,
// holding {pid, root, at}), so older clients keep excluding each other. Fairness comes from a queue
// next to it: every waiter writes a ticket named by the time it started waiting, and only the
// oldest live ticket may take the file. Tickets of dead processes are dropped.
//
//   import { acquirePerfLock } from "./lock.mjs";  const release = await acquirePerfLock();
//   node apps/lynx/scripts/perf/lock.mjs --hold [--label text]   # hold until SIGINT/SIGTERM
import {
  closeSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

export const LOCK = join(tmpdir(), "synara-perf-compare.lock");
export const QUEUE = `${LOCK}.queue`;

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/** Live tickets, oldest first; dead waiters' tickets are removed. */
export function queue() {
  mkdirSync(QUEUE, { recursive: true });
  const tickets = [];
  for (const name of readdirSync(QUEUE).sort()) {
    const ticket = readJson(join(QUEUE, name));
    if (!ticket || !alive(ticket.pid)) rmSync(join(QUEUE, name), { force: true });
    else tickets.push({ name, ...ticket });
  }
  return tickets;
}

/** The current holder, or null; a holder whose process is gone is cleared. */
export function holder() {
  const current = readJson(LOCK);
  if (current && alive(current.pid)) return current;
  rmSync(LOCK, { force: true });
  return null;
}

export async function acquirePerfLock({
  timeoutMs = 30 * 60 * 1000,
  root = process.cwd(),
  label = "",
  log = () => {},
} = {}) {
  const at = Date.now();
  const name = `${String(at).padStart(15, "0")}-${process.pid}.json`;
  const ticketPath = join(QUEUE, name);
  mkdirSync(QUEUE, { recursive: true });
  writeFileSync(ticketPath, JSON.stringify({ pid: process.pid, root, label, at }));
  const dropTicket = () => rmSync(ticketPath, { force: true });
  process.on("exit", dropTicket);
  let lastLog = 0;
  try {
    for (;;) {
      const waiting = queue();
      const first = waiting[0]?.name === name;
      const current = holder();
      if (first && !current) {
        try {
          const fd = openSync(LOCK, "wx");
          writeFileSync(fd, JSON.stringify({ pid: process.pid, root, label, at: Date.now() }));
          closeSync(fd);
          dropTicket();
          return () => {
            if (readJson(LOCK)?.pid === process.pid) unlinkSync(LOCK);
          };
        } catch {
          // Someone without a ticket (an older client) took it first; keep our place.
        }
      }
      if (Date.now() - at > timeoutMs)
        throw new Error(
          `perf lock not acquired in ${Math.round(timeoutMs / 1000)} s; holder ${JSON.stringify(current)}`,
        );
      if (Date.now() - lastLog > 15000) {
        lastLog = Date.now();
        const ahead = waiting.findIndex((t) => t.name === name);
        log(
          `waiting for the perf lock: held by pid ${current?.pid ?? "—"} (${current?.root ?? ""}), ${ahead} ahead in the queue`,
        );
      }
      await sleep(1000);
    }
  } catch (error) {
    dropTicket();
    throw error;
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const { values } = parseArgs({
    options: {
      hold: { type: "boolean", default: false },
      label: { type: "string", default: "" },
      "timeout-s": { type: "string", default: "7200" },
    },
  });
  if (!values.hold) {
    console.log(JSON.stringify({ holder: holder(), queue: queue() }, null, 2));
  } else {
    const release = await acquirePerfLock({
      timeoutMs: Number(values["timeout-s"]) * 1000,
      label: values.label,
      log: (m) => console.error(m),
    });
    console.log(`holding ${LOCK} as pid ${process.pid}; SIGINT or SIGTERM releases it`);
    for (const signal of ["SIGINT", "SIGTERM"])
      process.on(signal, () => {
        release();
        process.exit(0);
      });
    setInterval(() => {}, 1 << 30);
  }
}
