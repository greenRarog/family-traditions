import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
async function login(page: Page, password: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await page.getByLabel("Твой семейный пароль").fill(password);
  await page.getByRole("button", { name: "Войти в парламент" }).click();
  await expect(
    page.getByRole("button", { name: "Эта неделя", exact: true }),
  ).toBeVisible();
}
test.beforeEach(async ({ request }) => {
  await request.post("/__reset", { data: {} });
});
for (const organizer of ["dad", "mom"]) {
  test(`${organizer}: подборка, порядок, самостоятельный выбор и история`, async ({
    browser,
    request,
  }) => {
    const contexts = await Promise.all(
      [0, 1, 2].map(() =>
        browser.newContext({ viewport: { width: 390, height: 844 } }),
      ),
    );
    const [parent, other, kid] = await Promise.all(
      contexts.map((c) => c.newPage()),
    );
    const errors: string[] = [];
    [parent, other, kid].forEach((p) =>
      p.on("pageerror", (e) => errors.push(e.message)),
    );
    await login(parent, organizer);
    await login(other, organizer === "dad" ? "mom" : "dad");
    await login(kid, "kid");
    await expect(
      kid.getByRole("button", { name: "Подготовить варианты" }),
    ).toHaveCount(0);
    await expect(kid.locator(".card")).toHaveCount(0);
    await parent.getByRole("button", { name: "Подготовить варианты" }).click();
    const send = parent.getByRole("button", { name: "Предложить дочери" });
    await expect(send).toBeDisabled();
    await parent
      .getByRole("button", { name: "Добавить: Пиццерия", exact: true })
      .click();
    await expect(send).toBeDisabled();
    await parent
      .getByRole("button", { name: "Добавить: Кинотеатр", exact: true })
      .click();
    await parent
      .getByRole("button", { name: "Добавить: Игровой клуб", exact: true })
      .click();
    await parent
      .getByRole("button", { name: "Добавить: Океанариум", exact: true })
      .click();
    await expect(
      parent.getByRole("button", {
        name: "Добавить: Лаборатория",
        exact: true,
      }),
    ).toBeDisabled();
    await parent
      .getByRole("button", { name: "Убрать: Океанариум", exact: true })
      .first()
      .click();
    await parent
      .getByRole("button", { name: "Убрать: Игровой клуб", exact: true })
      .first()
      .click();
    await parent
      .getByRole("button", { name: "Раньше: Кинотеатр", exact: true })
      .click();
    // A polling refresh must not discard the local draft.
    await parent.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(parent.locator(".shortlist li").first()).toContainText(
      "Кинотеатр",
    );
    await parent.setViewportSize({ width: 320, height: 844 });
    expect(
      await parent.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await parent.screenshot({
      path: `test-results/shortlist-${organizer}.png`,
      fullPage: true,
    });
    await send.click();
    await expect(
      parent.getByRole("heading", { name: "Теперь выбирает дочь" }),
    ).toBeVisible();
    await other.reload();
    await expect(
      other.getByRole("button", { name: "Подготовить варианты" }),
    ).toHaveCount(0);
    await kid.reload();
    await expect(kid.locator(".card")).toHaveCount(2);
    await expect(kid.locator(".card h3").first()).toHaveText("Кинотеатр");
    for (const width of [320, 390, 768, 1440]) {
      await kid.setViewportSize({ width, height: 900 });
      expect(
        await kid.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    await kid.setViewportSize({ width: 390, height: 844 });
    await kid.screenshot({
      path: `test-results/selection-${organizer}.png`,
      fullPage: true,
    });
    await kid
      .locator(".card")
      .filter({
        has: kid.getByRole("heading", { name: "Кинотеатр", exact: true }),
      })
      .click();
    await expect(kid.getByRole("dialog")).toContainText("готовим попкорн");
    await kid.getByRole("button", { name: "Назад", exact: true }).click();
    await expect(kid.getByRole("dialog")).toHaveCount(0);
    await expect(kid.locator(".card").first()).toBeFocused();
    const stateBefore = await kid.evaluate(() =>
      fetch("/api/state").then((r) => r.json()),
    );
    expect(stateBefore.state.weeks[0].status).toBe("selection");
    await kid.locator(".card").first().click();
    await kid.getByRole("button", { name: "Выбираю!", exact: true }).click();
    await expect(
      kid.getByRole("heading", { name: "У нас есть семейный план!" }),
    ).toBeVisible();
    await expect(
      kid.getByRole("button", { name: "Событие состоялось" }),
    ).toHaveCount(0);
    await expect(
      kid.getByRole("button", { name: "Пропустить эту неделю" }),
    ).toHaveCount(0);
    await parent.reload();
    await expect(parent.locator(".winner h2")).toHaveText("Кинотеатр");
    await expect(
      parent.getByRole("button", { name: "Событие состоялось" }),
    ).toBeDisabled();
    await request.post("/__clock", { data: { now: "2026-12-05T10:00:00Z" } });
    await parent.reload();
    await parent.getByRole("button", { name: "Событие состоялось" }).click();
    await parent.getByRole("button", { name: "Да, подтверждаю" }).click();
    await expect(
      parent.getByRole("heading", { name: "Подготовим варианты?" }),
    ).toBeVisible();
    await kid.reload();
    await kid.getByRole("button", { name: "История", exact: true }).click();
    await kid.locator(".history > button").first().click();
    await expect(kid.getByRole("dialog")).toContainText(
      "Кинотеатр — выбор дочери",
    );
    await expect(kid.getByRole("dialog")).toContainText("Пиццерия");
    await kid.keyboard.press("Escape");
    await expect(kid.locator(".history > button").first()).toBeFocused();
    await kid.screenshot({
      path: `test-results/history-${organizer}.png`,
      fullPage: true,
    });
    expect(errors).toEqual([]);
    for (const c of contexts) await c.close();
  });
}
test("родитель пропускает подготовку, а дочь видит старую историю без звёзд", async ({
  page,
  request,
}) => {
  await login(page, "dad");
  await page.getByRole("button", { name: "Пропустить эту неделю" }).click();
  await page.getByRole("button", { name: "Да, подтверждаю" }).click();
  await expect(
    page.getByRole("heading", { name: "Эту неделю пропускаем" }),
  ).toBeVisible();
  await request.post("/__reset", { data: { legacy: true } });
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await page.getByRole("button", { name: "Выйти из аккаунта" }).click();
  await login(page, "kid");
  await page.getByRole("button", { name: "История", exact: true }).click();
  await page.locator(".history > button").first().click();
  await expect(page.getByRole("dialog")).toContainText(
    "Выбор по прежним правилам",
  );
  await expect(page.getByRole("dialog")).toContainText("Кинотеатр");
  await expect(page.getByRole("dialog")).not.toContainText("★");
});

test("описание проекта и раскрывающийся вход на телефоне и компьютере", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Семейный парламент." }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Исходный код на GitHub" }),
  ).toHaveAttribute("href", "https://github.com/greenRarog/family-traditions");
  await expect(page.getByLabel("Твой семейный пароль")).toHaveCount(0);
  const toggle = page.getByRole("button", { name: "Войти", exact: true });
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await toggle.click();
    await expect(page.getByLabel("Твой семейный пароль")).toBeFocused();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
  }
  await toggle.click();
  await page.getByLabel("Твой семейный пароль").fill("wrong");
  await page.getByRole("button", { name: "Войти в парламент" }).click();
  await expect(page.getByRole("alert")).toHaveText("Неверный пароль");
  await expect(page.getByRole("button", { name: "Повторить" })).toHaveCount(0);
  await page.getByRole("heading", { name: "Семейный парламент." }).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await page.reload();
  await expect(toggle).toBeVisible();
  await page.screenshot({
    path: "test-results/landing-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "test-results/landing-mobile.png",
    fullPage: true,
  });
});
