import * as React from 'react';
import { StatusBar } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { func } from './src/constants';
import { LawaihProvider } from './src/context/LawaihContext';
import { LawaihGuideProvider } from './src/context/LawaihGuideContext';
import { AppShell } from './src/components/AppShell';
import { ErrorBoundary } from './src/components/ErrorBoundary';

export default function App() {
  const [isLoading, setIsLoading] = React.useState(true);

  React.useEffect(() => {
    async function prepare() {
      try {
        await SplashScreen.preventAutoHideAsync();
        await func.loadAssetsAsync();
      } catch {
        // continue gracefully
      } finally {
        setIsLoading(false);
      }
    }
    prepare();
  }, []);

  React.useEffect(() => {
    if (!isLoading) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [isLoading]);

  if (isLoading) {
    return null;
  }

  return (
    <ErrorBoundary>
      <LawaihProvider>
        <LawaihGuideProvider>
          <StatusBar barStyle="light-content" backgroundColor="#000000" />
          <AppShell />
        </LawaihGuideProvider>
      </LawaihProvider>
    </ErrorBoundary>
  );
}
