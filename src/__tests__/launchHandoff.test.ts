import { LAUNCH_PAW_SIZE, PAW_BOX, pawLanding } from "@/features/launch/launchGeometry";
import {
  finishLaunch,
  getLaunchTarget,
  isLaunchPending,
  registerLaunchTarget,
  resetLaunchForTests,
} from "@/features/launch/launchHandoff";
import type { View } from "react-native";

jest.mock("react-native", () => ({ Platform: { select: (o: { default?: unknown }) => o.default } }));
jest.mock("react-native-reanimated", () => ({ Easing: { bezier: jest.fn(), linear: jest.fn() } }));

const appConfig = require("../../app.json").expo;

const view = (name: string) => ({ name }) as unknown as View;

describe("launch paw landing", () => {
  it("covers the paw in the PAWS mark exactly", () => {
    const window = { width: 390, height: 844 };
    const mark = { x: 92, y: 53, width: 16, height: 16 };
    const to = pawLanding(mark, window);
    const size = LAUNCH_PAW_SIZE * to.scale;
    const left = window.width / 2 + to.x - size / 2;
    const top = window.height / 2 + to.y - size / 2;
    const unit = mark.width / 24;

    expect(left).toBeCloseTo(mark.x + PAW_BOX.x * unit);
    expect(top).toBeCloseTo(mark.y + PAW_BOX.y * unit);
    expect(size).toBeCloseTo(PAW_BOX.size * unit);
  });

  it("starts at the size and colour of the native splash", () => {
    const splash = appConfig.plugins.find((p: unknown) => Array.isArray(p) && p[0] === "expo-splash-screen")[1];
    const { accent } = require("@/constants/design");
    expect(splash.imageWidth).toBe(LAUNCH_PAW_SIZE);
    expect(splash.backgroundColor).toBe(accent.deep);
  });
});

describe("launch handoff", () => {
  beforeEach(resetLaunchForTests);

  it("lands on the first mark and runs once", () => {
    registerLaunchTarget(view("first"));
    registerLaunchTarget(view("second"));
    expect(getLaunchTarget()).toEqual({ name: "first" });

    finishLaunch();
    expect(isLaunchPending()).toBe(false);
    registerLaunchTarget(view("later"));
    expect(getLaunchTarget()).toBeNull();
  });

  it("forgets a mark that left the screen", () => {
    registerLaunchTarget(view("first"));
    registerLaunchTarget(null);
    expect(getLaunchTarget()).toBeNull();
  });
});
