const GOOGLE_MAPS_API_KEY = process.env.GOOGLE_MAPS_API_KEY ?? null;

module.exports = ({ config }) => ({
  ...config,
  plugins: [
    ...(config.plugins ?? []),
    "expo-video",
    [
      "react-native-maps",
      GOOGLE_MAPS_API_KEY
        ? { iosGoogleMapsApiKey: GOOGLE_MAPS_API_KEY, androidGoogleMapsApiKey: GOOGLE_MAPS_API_KEY }
        : {},
    ],
    [
      "expo-location",
      {
        locationWhenInUsePermission:
          "PAWS uses your location to draw your walks and measure distance, find vets near you, and play outdoor games and nearby rooms.",
      },
    ],
  ],
  extra: {
    ...config.extra,
    // Gemini is called through the `gemini` Supabase edge function; its key is a function secret, never bundled.
    googleMapsConfigured: Boolean(GOOGLE_MAPS_API_KEY),
    googleMapsKey: GOOGLE_MAPS_API_KEY,
  },
});
