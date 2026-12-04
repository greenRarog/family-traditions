import { it, expect, beforeEach, afterEach } from "vitest";
import {
  mkdtemp,
  readFile,
  writeFile,
  readdir,
  rm,
  mkdir,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Storage } from "../src/server/storage";
import { legacyState } from "./legacy-fixture";
import { migrate } from "../src/domain/migrate";
import {
  publicState,
  current,
  choose,
  propose,
  complete,
  tick,
} from "../src/domain/engine";
let dir: string, path: string;
const now = "2026-12-04T10:00:00Z";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "parliament-migration-"));
  path = join(dir, "state.json");
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});
it.each(["open", "scheduled", "completed", "skipped"] as const)(
  "мигрирует %s, сохраняет оригинал и сессии, повторный запуск ничего не дублирует",
  async (status) => {
    const old = legacyState(status),
      raw = JSON.stringify(old, null, 2);
    await writeFile(path, raw);
    await writeFile(join(dir, "sessions.json"), "session-fixture");
    const storage = new Storage(path, () => now);
    await storage.init();
    const s = await storage.transaction((s) => s);
    expect(s.schemaVersion).toBe(2);
    expect(s.revision).toBe(13);
    expect(s).not.toHaveProperty("stars");
    expect(s).not.toHaveProperty("queue");
    expect(s.weeks[0].legacy).toEqual(old.votings[0]);
    const backups = (await readdir(dir)).filter((n) => n.endsWith(".bak"));
    expect(backups).toHaveLength(1);
    expect(await readFile(join(dir, backups[0]), "utf8")).toBe(raw);
    expect((await stat(join(dir, backups[0]))).mode & 0o777).toBe(0o600);
    expect(await readFile(join(dir, "sessions.json"), "utf8")).toBe(
      "session-fixture",
    );
    await new Storage(path, () => now).init();
    expect(await storage.transaction((s) => s)).toEqual(s);
    expect((await readdir(dir)).filter((n) => n.endsWith(".bak"))).toHaveLength(
      1,
    );
    if (status === "open") {
      expect(s.weeks[0].skipReason).toBe("migration");
      expect(current(s)!.status).toBe("preparation");
      expect(current(s)!.notBeforeSaturday).toBe("2026-12-05");
    }
  },
);
it("старый гарантированный результат сохраняется, очередь не создаёт новых событий", () => {
  const old = legacyState("scheduled");
  old.votings[0].resolutionType = "guaranteed";
  old.votings[0].guaranteedParticipantIds = ["daughter"];
  const s = migrate(old, now);
  expect(s.weeks).toHaveLength(1);
  expect(current(s)!.legacy!.resolutionType).toBe("guaranteed");
  complete(s, "father", current(s)!.id, "2026-12-05T10:00:00Z");
  tick(s, "2026-12-05T10:00:00Z");
  expect(current(s)!.status).toBe("preparation");
});
it("закрывает старое открытое голосование без разрешения и раскрывает голоса только в исходную субботу", () => {
  const old = legacyState();
  const s = migrate(old, now);
  expect(publicState(s, "mother", now).weeks[0].legacy!.votes).toEqual({});
  expect(publicState(s, "daughter", now).weeks[0].legacy!.votes).toEqual({
    daughter: "cinema",
  });
  expect(
    publicState(s, "mother", "2026-12-05T10:00:00Z").weeks[0].legacy!.votes,
  ).toEqual(old.votings[0].votes);
  expect(JSON.stringify(publicState(s, "mother", now))).not.toContain(
    "awardedStars",
  );
  propose(s, "mother", current(s)!.id, ["pizza", "cinema"], now);
  choose(s, "daughter", current(s)!.id, "cinema", now);
  expect(current(s)!.scheduledDate).toBe("2026-12-05");
});
it("просроченное open начинает подготовку на сегодня, а назначенное остаётся просроченным", () => {
  const time = "2026-12-12T10:00:00Z";
  expect(current(migrate(legacyState(), time))!.notBeforeSaturday).toBe(
    "2026-12-12",
  );
  expect(current(migrate(legacyState("scheduled"), time))!.scheduledDate).toBe(
    "2026-12-05",
  );
});
it("не создаёт новый выбор после раннего старого пропуска", () => {
  const s = migrate(legacyState("skipped"), now);
  expect(s.weeks).toHaveLength(1);
  tick(s, "2026-12-05T10:00:00Z");
  expect(current(s)!.notBeforeSaturday).toBe("2026-12-12");
});
it.each([
  "broken",
  JSON.stringify({ schemaVersion: 99 }),
  JSON.stringify({
    ...legacyState(),
    votings: [
      legacyState().votings[0],
      { ...legacyState().votings[0], id: "duplicate" },
    ],
  }),
])("не заменяет некорректный исходник", async (raw) => {
  await writeFile(path, raw);
  await expect(new Storage(path, () => now).init()).rejects.toThrow();
  expect(await readFile(path, "utf8")).toBe(raw);
});
it("ошибка атомарной записи не меняет состояние, следующий запрос выполняется", async () => {
  const storage = new Storage(path);
  await storage.init();
  const before = await readFile(path, "utf8");
  await mkdir(path + ".tmp");
  await expect(storage.transaction((s) => tick(s, now))).rejects.toThrow();
  expect(await readFile(path, "utf8")).toBe(before);
  await rm(path + ".tmp", { recursive: true });
  await storage.transaction((s) => tick(s, now));
  expect(await storage.transaction((s) => s.weeks.length)).toBe(1);
});
it("сбой записи миграции сохраняет исходник и бэкап, повторный запуск завершает миграцию", async () => {
  const raw = JSON.stringify(legacyState());
  await writeFile(path, raw);
  await mkdir(path + ".tmp");
  await expect(new Storage(path, () => now).init()).rejects.toThrow();
  expect(await readFile(path, "utf8")).toBe(raw);
  const backup = (await readdir(dir)).find((n) => n.endsWith(".bak"))!;
  expect(await readFile(join(dir, backup), "utf8")).toBe(raw);
  await rm(path + ".tmp", { recursive: true });
  await new Storage(path, () => now).init();
  expect(JSON.parse(await readFile(path, "utf8")).schemaVersion).toBe(2);
});

it("невозможность создать резервную копию останавливает миграцию до изменения исходника", async () => {
  // The state filename fits NAME_MAX, but its backup name does not.
  const longPath = join(dir, "s".repeat(240));
  const raw = JSON.stringify(legacyState());
  await writeFile(longPath, raw);
  await expect(new Storage(longPath, () => now).init()).rejects.toThrow();
  expect(await readFile(longPath, "utf8")).toBe(raw);
});
