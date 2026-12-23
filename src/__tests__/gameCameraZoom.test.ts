type Zoom = typeof import("../features/game/flow/gameCameraZoom");

function load(native: unknown, os = "ios"): Zoom {
  let loaded!: Zoom;
  jest.isolateModules(() => {
    jest.doMock("react", () => ({ ...jest.requireActual("react"), useState: (value: unknown) => [value, jest.fn()] }));
    jest.doMock("react-native", () => ({ Platform: { OS: os }, StyleSheet: { create: (value: unknown) => value }, Text: "Text" }));
    jest.doMock("expo", () => ({ requireOptionalNativeModule: () => native }));
    jest.doMock("@/components/ui/PressScale", () => ({ PressScale: "PressScale" }));
    loaded = require("../features/game/flow/gameCameraZoom");
  });
  return loaded;
}

test("game cameras open at 0.7x on the back camera when the phone has the wider lens", () => {
  const { useGameCameraZoom, wideZoomProps } = load({ pawsWideZoomAvailable: true });
  expect(useGameCameraZoom()).toMatchObject({ available: true, wide: true });
  expect(wideZoomProps(true)).toEqual({ pawsWideZoom: 0.7 });
  expect(wideZoomProps(false)).toEqual({});
});

test("the front camera, phones without the lens, older builds and Android stay at 1x with no button", () => {
  const plain = { available: false, wide: false };
  expect(load({ pawsWideZoomAvailable: true }).useGameCameraZoom("front")).toMatchObject(plain);
  expect(load({ pawsWideZoomAvailable: false }).useGameCameraZoom()).toMatchObject(plain);
  expect(load({}).useGameCameraZoom()).toMatchObject(plain);
  expect(load(null).useGameCameraZoom()).toMatchObject(plain);
  expect(load({ pawsWideZoomAvailable: true }, "android").useGameCameraZoom()).toMatchObject(plain);
});
