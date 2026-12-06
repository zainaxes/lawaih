import React from 'react';
import { LawaihEditorialSite } from '../../components/marketing/LawaihEditorialSite';
import { MarketingPageKey } from '../../components/marketing/marketingData';

interface CreatorLandingScreenProps {
  isSignedIn: boolean;
  page?: MarketingPageKey;
  onNavigateCreator: (subPath: string) => void;
}

export const CreatorLandingScreen: React.FC<CreatorLandingScreenProps> = ({
  isSignedIn,
  page = 'home',
  onNavigateCreator,
}) => {
  return (
    <LawaihEditorialSite
      variant="creators"
      page={page}
      isSignedIn={isSignedIn}
      onNavigateAppPath={onNavigateCreator}
    />
  );
};
