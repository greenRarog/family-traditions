import { mkdir, readFile, open, rename, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname } from "node:path";
import { initial, type State } from "../domain/engine";
import { stateSchema } from "../domain/model";
import { legacySchema } from "../domain/legacy";
import { migrate } from "../domain/migrate";
export class Storage {
  private tail: Promise<unknown> = Promise.resolve();
  constructor(
    private path: string,
    private now: () => string = () => new Date().toISOString(),
  ) {}
  async init() {
    await mkdir(dirname(this.path), { recursive: true });
    let raw: string;
    try {
      raw = await readFile(this.path, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") {
        await this.save(initial());
        return;
      }
      throw e;
    }
    try {
      const data = JSON.parse(raw);
      if (data.schemaVersion === 1) {
        legacySchema.parse(data);
        const backup = await open(
          `${this.path}.v1-${randomUUID()}.bak`,
          "wx",
          0o600,
        );
        try {
          await backup.writeFile(raw);
          await backup.sync();
        } finally {
          await backup.close();
        }
        await this.save(migrate(data, this.now()));
      } else stateSchema.parse(data);
    } catch (error) {
      throw new Error(
        "Файл состояния повреждён или несовместим, либо миграция не завершена. Исходные данные сохранены.",
        { cause: error },
      );
    }
  }
  private async save(s: State) {
    stateSchema.parse(s);
    const temp = `${this.path}.tmp`;
    try {
      const handle = await open(temp, "w", 0o600);
      try {
        await handle.writeFile(JSON.stringify(s));
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temp, this.path);
    } catch (error) {
      await unlink(temp).catch(() => {});
      throw error;
    }
  }
  transaction<T>(fn: (state: State) => T): Promise<T> {
    const operation = this.tail.then(async () => {
      const state = stateSchema.parse(
        JSON.parse(await readFile(this.path, "utf8")),
      );
      const before = JSON.stringify(state);
      const result = fn(state);
      if (JSON.stringify(state) !== before) {
        state.revision++;
        await this.save(state);
      }
      return result;
    });
    this.tail = operation.catch(() => {});
    return operation;
  }
}
