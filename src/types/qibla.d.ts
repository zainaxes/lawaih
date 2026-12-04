declare module 'react-native-qibla-compass' {
  export function useQiblaCompass(): {
    qiblad: number;
    compassDirection: string;
    compassDegree: number;
    compassRotate: number;
    kabaRotate: number;
    error: string | null;
    isLoading: boolean;
    reinitCompass: () => Promise<void>;
  };
}
