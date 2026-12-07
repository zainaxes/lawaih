import * as React from 'react';
import PropTypes from 'prop-types';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, gStyle } from '../constants';

const LEGACY_TO_IONICON = {
  'chevron-right': 'chevron-forward',
  'more-horizontal': 'ellipsis-horizontal',
  music: 'musical-notes-outline',
  disc: 'disc-outline',
  user: 'person-outline',
  list: 'list-outline',
  radio: 'radio-outline',
  podcast: 'mic-outline',
  download: 'download-outline',
  clock: 'time-outline',
  heart: 'heart-outline',
};

function LineItemCategory({
  icon,
  onPress,
  title,
  disableRightSide
}) {
  const ionName = LEGACY_TO_IONICON[icon] || icon || 'musical-notes-outline';

  return (
    <TouchableOpacity
      activeOpacity={gStyle.activeOpacity}
      onPress={onPress}
      style={styles.container}
    >
      <View style={gStyle.flexRowCenterAlign}>
        <Ionicons color={colors.greyInactive} name={ionName} size={24} />
        <Text style={styles.title}>{title}</Text>
      </View>

      {disableRightSide ? null : (
        <View style={styles.containerRight}>
          <Ionicons color={colors.greyInactive} name="chevron-forward" size={20} />
        </View>
      )}
    </TouchableOpacity>
  );
}

LineItemCategory.defaultProps = {
  disableRightSide: null,
  iconLibrary: 'Ionicons'
};

LineItemCategory.propTypes = {
  // required
  icon: PropTypes.string.isRequired,
  onPress: PropTypes.func.isRequired,
  title: PropTypes.string.isRequired,

  // optional
  disableRightSide: PropTypes.bool,
  iconLibrary: PropTypes.oneOfType([PropTypes.string, PropTypes.bool])
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingVertical: 10,
    width: '100%'
  },
  title: {
    ...gStyle.textSpotify14,
    color: colors.white,
    marginLeft: 16
  },
  containerRight: {
    alignItems: 'flex-end',
    flex: 1
  }
});

export default LineItemCategory;
