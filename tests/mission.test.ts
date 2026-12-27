import { describe, expect, it } from "vitest";
import { missionInputSchema } from "../src/domain/mission";

describe("mission requests", () => {
  it("keeps the existing fixture request backward compatible", () => {
    expect(missionInputSchema.parse({})).toEqual({scenario:"normal", mode:"fixture", threshold:75, depth:"standard"});
  });
  it("accepts bounded scenarios and an integer threshold", () => {
    expect(missionInputSchema.safeParse({scenario:"bad-work", threshold:80}).success).toBe(true);
    for (const threshold of [0, 101, 75.5, "75"]) expect(missionInputSchema.safeParse({threshold}).success).toBe(false);
  });
  it("rejects live attacks and arbitrary arguments or identities", () => {
    expect(missionInputSchema.safeParse({mode:"live", scenario:"impersonation"}).success).toBe(false);
    expect(missionInputSchema.safeParse({scenario:"anything"}).success).toBe(false);
    expect(missionInputSchema.safeParse({agentId:"victim", report:{}}).success).toBe(false);
  });
});
