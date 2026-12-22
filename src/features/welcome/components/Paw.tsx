import Svg, { Circle, Ellipse, G } from "react-native-svg";

import { text } from "@/constants/design";

/** The paw from the PAWS mark. The app icon and splash image are drawn from the same shapes. */
export const Paw = ({ size, viewBox = "0 0 24 24" }: { size: number; viewBox?: string }) => (
  <Svg width={size} height={size} viewBox={viewBox}>
    <G fill={text.primary}>
      <Ellipse cx="5.5" cy="8" rx="3" ry="4" transform="rotate(-16 5.5 8)" />
      <Circle cx="12" cy="5" r="3.4" />
      <Ellipse cx="18.5" cy="8" rx="3" ry="4" transform="rotate(16 18.5 8)" />
      <Ellipse cx="12" cy="16" rx="6" ry="5" />
    </G>
  </Svg>
);
