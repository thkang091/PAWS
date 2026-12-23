import { CARE_SILVER_MS, getCareSilver, showCareSilver } from "@/features/care/state/careSilver";

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.runOnlyPendingTimers();
  jest.useRealTimers();
});

it("shows what the server paid, then clears", () => {
  showCareSilver(5);
  expect(getCareSilver()?.amount).toBe(5);
  jest.advanceTimersByTime(CARE_SILVER_MS);
  expect(getCareSilver()).toBeNull();
});

it("shows nothing when nothing was paid", () => {
  showCareSilver(0);
  expect(getCareSilver()).toBeNull();
});

it("adds up routines finished together and stays up for the last one", () => {
  showCareSilver(5);
  jest.advanceTimersByTime(CARE_SILVER_MS - 100);
  showCareSilver(5);
  jest.advanceTimersByTime(CARE_SILVER_MS - 100);
  expect(getCareSilver()).toEqual({ amount: 10, beat: 2 });
  jest.advanceTimersByTime(100);
  expect(getCareSilver()).toBeNull();
});
