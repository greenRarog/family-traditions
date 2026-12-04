import { it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { Storage } from "../src/server/storage";
import { createApp, type Config } from "../src/server/app";
import { Sessions, SESSION_LIFETIME } from "../src/server/sessions";
let dir: string, storage: Storage, server: Server, base: string;
let now = "2026-11-13T10:00:00Z";
let config: Config;
async function start() {
  server = createApp(config, storage).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw Error();
  base = `http://127.0.0.1:${address.port}`;
}
async function restart() {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  storage = new Storage(join(dir, "state.json"));
  await storage.init();
  await start();
}
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "family-test-"));
  storage = new Storage(join(dir, "state.json"));
  await storage.init();
  now = "2026-11-13T10:00:00Z";
  config = {
    passwords: { father: "dad55", mother: "mom55", daughter: "kid55" },
    secret: "a".repeat(32),
    dataPath: join(dir, "state.json"),
    secure: false,
    now: () => now,
  };
  await start();
});
afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await rm(dir, { recursive: true, force: true });
});
async function request(
  path: string,
  cookie = "",
  method = "GET",
  body?: unknown,
) {
  return fetch(base + path, {
    method,
    headers: {
      Origin: base,
      Cookie: cookie,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}
async function login(password: string) {
  const r = await request("/api/auth/login", "", "POST", { password });
  expect(r.status).toBe(200);
  return r.headers.get("set-cookie")!.split(";")[0];
}
it("права, конкурирующие подборки и выборы, сохранение после перезапуска", async () => {
  expect((await request("/api/state")).status).toBe(401);
  const [dad, mom, kid] = await Promise.all(
    ["dad55", "mom55", "kid55"].map(login),
  );
  const state = await (await request("/api/state", dad)).json();
  const id = state.state.currentWeekId;
  expect(await (await request("/api/activities", kid)).json()).toEqual([]);
  expect(
    (
      await request(`/api/weeks/${id}/propose`, kid, "POST", {
        activityIds: ["pizza", "cinema"],
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await request(`/api/weeks/${id}/propose`, dad, "POST", {
        activityIds: ["pizza", "cinema"],
        organizerId: "mother",
      })
    ).status,
  ).toBe(400);
  const offered = await Promise.all(
    [dad, mom].map((c) =>
      request(`/api/weeks/${id}/propose`, c, "POST", {
        activityIds: ["cinema", "pizza"],
      }),
    ),
  );
  expect(offered.map((r) => r.status).sort()).toEqual([200, 409]);
  const forChild = await (await request("/api/state", kid)).json();
  expect(forChild.activities.map((a: { id: string }) => a.id).sort()).toEqual([
    "cinema",
    "pizza",
  ]);
  expect(
    (
      await request(`/api/weeks/${id}/choose`, dad, "POST", {
        activityId: "cinema",
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await request(`/api/weeks/${id}/choose`, kid, "POST", {
        activityId: "fort",
      })
    ).status,
  ).toBe(400);
  const choices = await Promise.all(
    ["pizza", "cinema"].map((activityId) =>
      request(`/api/weeks/${id}/choose`, kid, "POST", { activityId }),
    ),
  );
  expect(choices.map((r) => r.status).sort()).toEqual([200, 409]);
  const disk = JSON.parse(await readFile(join(dir, "state.json"), "utf8"));
  expect(disk.weeks[0].status).toBe("scheduled");
  expect(disk).not.toHaveProperty("stars");
  await restart();
  const reloaded = await (await request("/api/state", kid)).json();
  expect(reloaded.state.weeks[0]).toMatchObject(disk.weeks[0]);
  expect((await request(`/api/weeks/${id}/skip`, kid, "POST")).status).toBe(
    403,
  );
  expect((await request(`/api/weeks/${id}/complete`, kid, "POST")).status).toBe(
    403,
  );
  expect((await request(`/api/weeks/${id}/complete`, dad, "POST")).status).toBe(
    409,
  );
  expect(
    (
      await fetch(base + `/api/weeks/${id}/skip`, {
        method: "POST",
        headers: { Cookie: dad, Origin: "https://evil.test" },
      })
    ).status,
  ).toBe(403);
  now = "2026-11-13T21:00:00Z";
  expect((await request(`/api/weeks/${id}/complete`, mom, "POST")).status).toBe(
    200,
  );
  expect((await request(`/api/weeks/${id}/complete`, dad, "POST")).status).toBe(
    200,
  );
  expect(
    (
      await request(`/api/votings/${id}/vote`, kid, "PUT", {
        activityId: "pizza",
      })
    ).status,
  ).toBe(404);
  const history = await (await request("/api/history", kid)).json();
  expect(history[0].activityIds).toEqual(["cinema", "pizza"]);
  expect(history[0].completedBy).toBe("mother");
});
it("повторное чтение создаёт один цикл; выбор и пропуск не оставляют частичного состояния", async () => {
  const dad = await login("dad55"),
    kid = await login("kid55");
  const reads = await Promise.all(
    Array.from({ length: 8 }, () =>
      request("/api/state", dad).then((r) => r.json()),
    ),
  );
  expect(new Set(reads.map((r) => r.state.currentWeekId)).size).toBe(1);
  const id = reads[0].state.currentWeekId;
  await request(`/api/weeks/${id}/propose`, dad, "POST", {
    activityIds: ["pizza", "cinema"],
  });
  const replies = await Promise.all([
    request(`/api/weeks/${id}/choose`, kid, "POST", { activityId: "pizza" }),
    request(`/api/weeks/${id}/skip`, dad, "POST"),
  ]);
  expect(replies[1].status).toBe(200);
  expect([200, 409]).toContain(replies[0].status);
  const disk = await storage.transaction((s) => s);
  expect(disk.weeks).toHaveLength(1);
  expect(disk.weeks[0].status).toBe("skipped");
  expect(!!disk.weeks[0].winnerActivityId).toBe(!!disk.weeks[0].selectedAt);
  expect(!!disk.weeks[0].selectedAt).toBe(!!disk.weeks[0].scheduledDate);
});
it("API отклоняет неправильные подборки без изменения состояния", async () => {
  const dad = await login("dad55");
  const state = await (await request("/api/state", dad)).json();
  const id = state.state.currentWeekId;
  for (const ids of [
    [],
    ["pizza"],
    ["pizza", "pizza"],
    ["pizza", "missing"],
    ["pizza", "cinema", "fort", "picnic", "disco"],
  ]) {
    expect(
      (
        await request(`/api/weeks/${id}/propose`, dad, "POST", {
          activityIds: ids,
        })
      ).status,
    ).toBe(400);
  }
  expect((await storage.transaction((s) => s.weeks[0])).status).toBe(
    "preparation",
  );
});
it("не теряет состояние при исключении и не перезаписывает поврежденный файл", async () => {
  const before = await readFile(join(dir, "state.json"), "utf8");
  await expect(
    storage.transaction((s) => {
      s.revision = 99;
      throw Error("failure");
    }),
  ).rejects.toThrow();
  expect(await readFile(join(dir, "state.json"), "utf8")).toBe(before);
  await writeFile(join(dir, "state.json"), "broken");
  await expect(new Storage(join(dir, "state.json")).init()).rejects.toThrow(
    "повреждён",
  );
  expect(await readFile(join(dir, "state.json"), "utf8")).toBe("broken");
});
it("сохраняет вход после перезапуска, обновляет cookie и отзывает выход навсегда", async () => {
  const response = await request("/api/auth/login", "", "POST", {
    password: "dad55",
  });
  const header = response.headers.get("set-cookie")!;
  expect(header).toContain(`Max-Age=${SESSION_LIFETIME / 1000}`);
  expect(header).toContain("HttpOnly");
  expect(header).toContain("SameSite=Strict");
  const cookie = header.split(";")[0];
  const token = cookie.slice("session=".length).split(".")[0];
  const disk = await readFile(join(dir, "sessions.json"), "utf8");
  expect(disk).not.toContain(token);
  expect(disk).not.toContain("dad55");
  await restart();
  const me = await request("/api/auth/me", cookie);
  expect(me.status).toBe(200);
  expect(await me.json()).toEqual({ participantId: "father" });
  expect(me.headers.get("set-cookie")).toContain("Max-Age=");
  expect((await request("/api/auth/me", cookie + ".extra")).status).toBe(401);
  expect((await request("/api/auth/logout", cookie, "POST")).status).toBe(200);
  await restart();
  expect((await request("/api/auth/me", cookie)).status).toBe(401);
});
it("смена пароля отзывает сессии участника, смена секрета — все сессии", async () => {
  const dad = await login("dad55"),
    mom = await login("mom55");
  config.passwords.father = "new55";
  await restart();
  expect((await request("/api/auth/me", dad)).status).toBe(401);
  expect((await request("/api/auth/me", mom)).status).toBe(200);
  config.secret = "b".repeat(32);
  await restart();
  expect((await request("/api/auth/me", mom)).status).toBe(401);
});
it("проверяет срок сессий и не заменяет повреждённый файл пустым", async () => {
  const cookie = await login("dad55");
  const path = join(dir, "sessions.json");
  const sessions = JSON.parse(await readFile(path, "utf8"));
  sessions[Object.keys(sessions)[0]].expires = Date.now() - 1;
  await writeFile(path, JSON.stringify(sessions));
  expect((await request("/api/auth/me", cookie)).status).toBe(401);
  await writeFile(path, "broken");
  expect(
    (await request("/api/auth/login", "", "POST", { password: "dad55" }))
      .status,
  ).toBe(500);
  expect(await readFile(path, "utf8")).toBe("broken");
});
it("сохраняет конкурентные сессии", async () => {
  const store = new Sessions(join(dir, "sessions.json"));
  await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      store.set(`token${i}`, {
        participant: "father",
        expires: Date.now() + SESSION_LIFETIME,
        credentials: "test",
      }),
    ),
  );
  expect(
    Object.keys(JSON.parse(await readFile(join(dir, "sessions.json"), "utf8"))),
  ).toHaveLength(10);
});
it("не доверяет поддельному X-Forwarded-For при прямом доступе", async () => {
  for (let i = 0; i < 10; i++) {
    await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: {
        Origin: base,
        "Content-Type": "application/json",
        "X-Forwarded-For": `198.51.100.${i}`,
      },
      body: JSON.stringify({ password: "wrong" }),
    });
  }
  expect(
    (await request("/api/auth/login", "", "POST", { password: "dad55" }))
      .status,
  ).toBe(429);
});
it("разделяет лимит по IP только за доверенным прокси", async () => {
  config.trustedProxy = "loopback";
  await restart();
  const attempt = (ip: string) =>
    fetch(base + "/api/auth/login", {
      method: "POST",
      headers: {
        Origin: base,
        "Content-Type": "application/json",
        "X-Forwarded-For": ip,
      },
      body: JSON.stringify({ password: "wrong" }),
    });
  for (let i = 0; i < 10; i++)
    expect((await attempt("198.51.100.1")).status).toBe(401);
  expect((await attempt("198.51.100.1")).status).toBe(429);
  expect((await attempt("198.51.100.2")).status).toBe(401);
});
