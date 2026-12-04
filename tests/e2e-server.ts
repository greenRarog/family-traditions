import express from "express";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/server/app";
import { Storage } from "../src/server/storage";
import { initial } from "../src/domain/engine";
import { migrate } from "../src/domain/migrate";
import { legacyState } from "./legacy-fixture";
let now = "2026-11-13T10:00:00Z";
const dir = await mkdtemp(join(tmpdir(), "parliament-e2e-"));
const storage = new Storage(join(dir, "state.json"));
await storage.init();
const app = express();
app.post("/__reset", express.json(), async (req, res) => {
  now = "2026-12-04T10:00:00Z";
  await storage.transaction((s) => {
    const next = req.body?.legacy
      ? migrate(legacyState("completed"), "2026-12-07T10:00:00Z")
      : initial();
    if (req.body?.legacy) now = "2026-12-07T10:00:00Z";
    s.weeks = next.weeks;
    s.currentWeekId = next.currentWeekId;
  });
  res.json({ ok: true });
});
app.post("/__clock", express.json(), (req, res) => {
  now = req.body.now;
  res.json({ ok: true });
});
app.use(
  createApp(
    {
      passwords: { father: "dad", mother: "mom", daughter: "kid" },
      secret: "test-only-secret-not-for-production",
      secure: false,
      dataPath: join(dir, "state.json"),
      now: () => now,
    },
    storage,
  ),
);
const server = app.listen(8091, "127.0.0.1");
process.on("SIGTERM", () =>
  server.close(() => {
    void rm(dir, { recursive: true, force: true }).then(() => process.exit());
  }),
);
