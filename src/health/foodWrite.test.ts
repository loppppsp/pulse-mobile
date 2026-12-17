// Food written to Health Connect: the record's shape, the permission gate, delete, and not reading our own food back.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteRecordsByUuids, getGrantedPermissions, insertRecords, readRecords } from "react-native-health-connect";
import { deleteFood, readAll, saveFoods } from "./connect";
import { PULSE_PACKAGE } from "./exerciseDedup";

vi.mock("react-native", () => ({ Platform: { OS: "android" }, PermissionsAndroid: { check: vi.fn() } }));
vi.mock("react-native-health-connect", () => ({ initialize: vi.fn(async () => true), readRecords: vi.fn(), getGrantedPermissions: vi.fn(), requestPermission: vi.fn(async () => []), insertRecords: vi.fn(async () => ["hc-1"]), deleteRecordsByUuids: vi.fn(async () => {}) }));

const granted = (yes: boolean) => vi.mocked(getGrantedPermissions).mockResolvedValue((yes ? [{ accessType: "write", recordType: "Nutrition" }] : []) as never);
const food = { id: "abc", ts: 1_800_000_000, data: { name: "Khao man kai", meal: "LUNCH", kcal: 600, protein: 30, carbs: 70, fat: null } };

beforeEach(() => vi.clearAllMocks());

describe("food write", () => {
  it("upserts by the entry id, leaving unknown nutrients out", async () => {
    granted(true);
    await saveFoods([food], 7);
    const [r] = vi.mocked(insertRecords).mock.calls[0][0] as unknown as Record<string, unknown>[];
    expect(r).toMatchObject({ recordType: "Nutrition", name: "Khao man kai", mealType: 2, energy: { value: 600, unit: "kilocalories" }, protein: { value: 30, unit: "grams" }, metadata: { clientRecordId: "abc", clientRecordVersion: 7 } });
    expect(r.totalFat).toBeUndefined();
  });
  it("writes and deletes nothing without the permission", async () => {
    granted(false);
    await saveFoods([food]);
    await deleteFood("abc");
    expect(insertRecords).not.toHaveBeenCalled();
    expect(deleteRecordsByUuids).not.toHaveBeenCalled();
  });
  it("deletes by client record id", async () => {
    granted(true);
    await deleteFood("abc");
    expect(deleteRecordsByUuids).toHaveBeenCalledWith("Nutrition", [], ["abc"]);
  });
  it("does not read its own food back, but keeps other apps'", async () => {
    vi.mocked(readRecords).mockResolvedValue({ records: [{ metadata: { dataOrigin: PULSE_PACKAGE } }, { metadata: { dataOrigin: "com.fitbit.FitbitMobile" } }] } as never);
    const out = await readAll("Nutrition", { start: new Date(0), end: new Date(1000) });
    expect(out).toEqual([{ metadata: { dataOrigin: "com.fitbit.FitbitMobile" } }]);
  });
});
