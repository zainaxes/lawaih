// Explicit development preview. Release builds cannot activate an unreviewed pilot.
export function pilotPreviewEnabled() {
  return __DEV__ && process.env.EXPO_PUBLIC_TADABBUR_PREVIEW === '1';
}
