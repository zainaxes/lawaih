import { Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

// app fonts
const spotifyLight = require('../assets/fonts/spotify-light.ttf');
const spotifyRegular = require('../assets/fonts/spotify-regular.ttf');
const spotifyBold = require('../assets/fonts/spotify-bold.ttf');

export default [
  Platform.OS === 'web'
    ? { ionicons: '/fonts/Ionicons.ttf' }
    : Ionicons.font,
  {
    spotifyLight,
    spotifyRegular,
    spotifyBold
  }
];
