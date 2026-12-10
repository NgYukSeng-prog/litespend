import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { AvatarId } from '../types/domain';
import { useTheme } from '../theme/ThemeContext';
import { AnimatedAvatar, AVATAR_OPTIONS } from './AnimatedAvatar';

interface AvatarPickerProps {
  selected: AvatarId;
  onSelect: (id: AvatarId) => void;
}

export function AvatarPicker({ selected, onSelect }: AvatarPickerProps) {
  const { theme } = useTheme();

  return (
    <View style={styles.grid}>
      {AVATAR_OPTIONS.map((item) => {
        const active = item.id === selected;
        return (
          <Pressable
            key={item.id}
            onPress={() => onSelect(item.id)}
            style={[
              styles.cell,
              {
                backgroundColor: active ? theme.colors.accentSoft : theme.colors.surface,
                borderColor: active ? theme.colors.accent : theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <AnimatedAvatar avatarId={item.id} size={48} animate={active} />
            <Text
              style={{
                fontSize: 11,
                fontWeight: active ? '800' : '600',
                color: active ? theme.colors.accent : theme.colors.textSecondary,
                textAlign: 'center',
              }}
              numberOfLines={1}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  cell: {
    width: '23%',
    minWidth: 74,
    paddingVertical: 10,
    paddingHorizontal: 4,
    alignItems: 'center',
    gap: 6,
    borderWidth: 1.5,
  },
});
