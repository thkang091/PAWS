// Web-only stand-in for react-native-maps, which ships native views only.
// metro.config.js maps the package here for web bundles so screens that
// import it still load in the browser preview; maps render as a placeholder.
import { forwardRef, type ReactNode } from "react";
import { Text, View, type StyleProp, type ViewStyle } from "react-native";

type MapProps = { style?: StyleProp<ViewStyle>; children?: ReactNode };

const MapView = forwardRef<View, MapProps>(function MapView({ style }, ref) {
  return <View ref={ref} style={[{ backgroundColor: "#E8EDE3", alignItems: "center", justifyContent: "center", minHeight: 120 }, style]}>
    <Text style={{ color: "#6B7266", fontSize: 13 }}>Map preview is available on iPhone</Text>
  </View>;
});

const Nothing = () => null;
export const Marker = Nothing;
export const Polyline = Nothing;
export const Polygon = Nothing;
export const Circle = Nothing;
export const Callout = Nothing;
export const PROVIDER_GOOGLE = "google";
export const PROVIDER_DEFAULT = undefined;
export type Region = { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number };
export type MapPressEvent = { nativeEvent: { coordinate: { latitude: number; longitude: number } } };
export default MapView;
