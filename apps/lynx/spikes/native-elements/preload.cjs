const fs = require("node:fs");
const { contextBridge } = require("lynxtron");
const out = process.env.PROBE_OUT || "/tmp/ne-probe.jsonl";
contextBridge.exposeInLynxBTS({
  log: (line) => { fs.appendFileSync(out, line + "\n"); return true; },
  quit: () => setTimeout(() => process.exit(0), 50),
});
