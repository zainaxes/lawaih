import * as React from 'react';
import { StatusBar } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { func } from './src/constants';
import { LawaihProvider } from './src/context/LawaihContext';
import { AppShell } from './src/components/AppShell';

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
    <LawaihProvider>
      <StatusBar barStyle="light-content" backgroundColor="#121212" />
      <AppShell />
    </LawaihProvider>
  );
}
