/** Same as `imageWidth` for expo-splash-screen in app.json, so the native splash and this paw overlap exactly. */
export const LAUNCH_PAW_SIZE = 200;

/** The paw's own box inside the 24-unit artwork. assets/splash-icon.png is cropped to the same box. */
export const PAW_BOX = { x: 2, y: 1.3, size: 20 } as const;

const ARTWORK = 24;

export type Rect = { x: number; y: number; width: number; height: number };

/** How far the centred launch paw moves and shrinks to cover the paw in the PAWS mark. */
export const pawLanding = (mark: Rect, window: { width: number; height: number }) => {
  const unit = mark.width / ARTWORK;
  const half = PAW_BOX.size / 2;
  return {
    x: mark.x + (PAW_BOX.x + half) * unit - window.width / 2,
    y: mark.y + (PAW_BOX.y + half) * unit - window.height / 2,
    scale: (PAW_BOX.size * unit) / LAUNCH_PAW_SIZE,
  };
};
