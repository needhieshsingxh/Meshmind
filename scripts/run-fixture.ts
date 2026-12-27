import { runFixture, type Scenario } from "../src/domain/fixture-run";

const scenarios: Scenario[] = ["normal", "impersonation", "fake-reviews", "bad-work"];
const scenario = scenarios.find(value => value === process.argv[2]);
if (!scenario) {
  console.error("Expected one of: " + scenarios.join(", "));
  process.exitCode = 1;
} else {
  const result = runFixture(scenario);
  console.log(JSON.stringify(result, null, 2));
  const expected = { normal: "verified", impersonation: "impersonation_and_replay_rejected", "fake-reviews": "unearned_reviews_rejected", "bad-work": "bad_work_rejected" };
  if (result.outcome !== expected[scenario]) process.exitCode = 1;
}
