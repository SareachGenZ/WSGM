import { updatePreferencesSchema } from "./user.entity.js";

describe("Platform defaults and personal preferences", () => {
  it.each([{ locale: "en" }, { locale: "km" }, { theme: "dark" }, { timezone: "Asia/Phnom_Penh" }])(
    "accepts a versioned change %j",
    (change) => {
      const input = { expectedVersion: 1, ...change };
      expect(updatePreferencesSchema.parse(input)).toEqual(input);
    },
  );
  it.each([
    {},
    { locale: "fr" },
    { theme: "auto" },
    { timezone: "+07:00" },
    { timezone: "Invalid/Zone" },
    { locale: "km", expectedVersion: 2147483647 },
    { theme: "dark", userId: "other" },
    { locale: "en", policy: {} },
    { theme: "light", maxUploadBytes: 1 },
  ])("rejects invalid or out-of-scope fields %j", (change) => {
    expect(updatePreferencesSchema.safeParse({ expectedVersion: 1, ...change }).success).toBe(
      false,
    );
  });
});
