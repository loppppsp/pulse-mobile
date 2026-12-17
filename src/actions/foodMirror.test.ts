// Food sent to Health Connect from the log actions: the first food of an app session catches up the last year, later
// ones send only what was logged or edited, and a write that finds the permission off makes the next one catch up.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { openMemoryStore } from "@/data/memory";
import type { Store } from "@/data/store";
import type { ActionCtx } from "./journal";
import { logEntry, logFoods, resetFoodMirror, updateFoodEntry } from "./log";

const fake = vi.hoisted(() => ({ allowed: true, saveFoods: vi.fn() }));
vi.mock("@/health/connect", () => ({ saveFoods: fake.saveFoods, deleteFood: vi.fn(async () => {}) }));

const TZ = "Asia/Bangkok";
const NOW = Date.parse("2026-10-02T06:00:00Z") / 1000;
let store: Store;
const c = (): ActionCtx => ({ store, profile: { birthDate: "1990-01-01", sex: "male", maxHr: null, heightCm: null, timeZone: TZ }, timeZone: TZ, nowS: () => NOW });
const toast = { name: "Toast", kcal: 80, protein: 4, carbs: 13.8, fat: 1.1 };
/** The names of the foods each call to saveFoods sent, once every expected call has landed. */
const sent = async (calls: number) => {
  await vi.waitFor(() => expect(fake.saveFoods).toHaveBeenCalledTimes(calls));
  return fake.saveFoods.mock.calls.map(([foods]) => (foods as { data: { name: string } }[]).map((f) => f.data.name).sort());
};

// Load the mocked module once, so two quick logs' dynamic imports both get it.
beforeAll(async () => {
  await import("@/health/connect");
});

beforeEach(() => {
  store = openMemoryStore();
  resetFoodMirror();
  fake.allowed = true;
  fake.saveFoods.mockReset();
  fake.saveFoods.mockImplementation(async () => fake.allowed);
});

describe("food mirror", () => {
  it("catches up the year on the first log, then sends only the new food", async () => {
    await store.addLoggedEntries([{ id: "old-1", type: "nutrition-log", ts: NOW - 30 * 86_400, day: "2026-09-02", data: { name: "Old soup", meal: "DINNER", kcal: 200 }, createdAt: NOW, source: "pulse" }]);
    await store.addLoggedEntries([{ id: "fitbit-1", type: "nutrition-log", ts: NOW - 86_400, day: "2026-10-01", data: { name: "Fitbit food", meal: "LUNCH", kcal: 300 }, createdAt: NOW, source: "health_connect" }]);
    await logEntry(c(), { kind: "food", meal: "BREAKFAST", ...toast });
    expect(await sent(1)).toEqual([["Old soup", "Toast"]]);
    await logFoods(c(), { meal: "LUNCH", via: "photo", items: [{ ...toast, name: "Rice" }, { ...toast, name: "Egg" }] });
    expect(await sent(2)).toEqual([["Old soup", "Toast"], ["Egg", "Rice"]]);
  });

  it("catches up once when two foods are logged back to back, and sends only the edited food after", async () => {
    await logEntry(c(), { kind: "food", meal: "BREAKFAST", ...toast });
    await logEntry(c(), { kind: "food", meal: "LUNCH", ...toast, name: "Noodles" });
    // The catch-up may read the log before or after the second food lands; the second food goes on its own either way.
    const [catchUp, second] = await sent(2);
    expect(catchUp).toContain("Toast");
    expect(second).toEqual(["Noodles"]);
    const row = (await store.loggedEntries(0)).find((r) => (r.data as { name: string }).name === "Toast")!;
    await updateFoodEntry(c(), { id: row.id, ts: row.ts, meal: "BREAKFAST", item: { ...toast, name: "Brown toast" } });
    expect((await sent(3))[2]).toEqual(["Brown toast"]);
    expect(fake.saveFoods.mock.calls[2][0]).toEqual([expect.objectContaining({ id: row.id })]);
  });

  it("catches up again after a write that found the permission off", async () => {
    await logEntry(c(), { kind: "food", meal: "BREAKFAST", ...toast });
    await sent(1);
    fake.allowed = false;
    await logEntry(c(), { kind: "food", meal: "LUNCH", ...toast, name: "Noodles" });
    expect((await sent(2))[1]).toEqual(["Noodles"]);
    fake.allowed = true;
    await logEntry(c(), { kind: "food", meal: "DINNER", ...toast, name: "Curry" });
    expect((await sent(3))[2]).toEqual(["Curry", "Noodles", "Toast"]);
  });

  it("does not send water or other entries", async () => {
    await logEntry(c(), { kind: "water", ml: 250 });
    await new Promise((r) => setTimeout(r, 20));
    expect(fake.saveFoods).not.toHaveBeenCalled();
  });
});
