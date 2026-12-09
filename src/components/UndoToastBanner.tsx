import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { RotateCcw, X } from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAppData } from '../state/AppDataContext';

export function UndoToastBanner() {
  const { theme } = useTheme();
  const { undoToast, undoLastBatch, dismissUndoToast } = useAppData();

  useEffect(() => {
    if (!undoToast) return;
    const timer = setTimeout(() => {
      dismissUndoToast();
    }, 8000);
    return () => clearTimeout(timer);
  }, [undoToast, dismissUndoToast]);

  if (!undoToast) return null;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.textPrimary,
          borderRadius: theme.radii.button,
        },
      ]}
    >
      <Text style={[styles.message, { color: theme.colors.background }]} numberOfLines={2}>
        {undoToast.summaryText}
      </Text>
      <Pressable
        onPress={() => void undoLastBatch()}
        style={[styles.undoBtn, { backgroundColor: theme.colors.accent, borderRadius: theme.radii.pill }]}
      >
        <RotateCcw size={14} color={theme.colors.accentText} />
        <Text style={[styles.undoText, { color: theme.colors.accentText }]}>Undo</Text>
      </Pressable>
      <Pressable onPress={dismissUndoToast} hitSlop={8}>
        <X size={16} color={theme.colors.background} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 92,
    left: 16,
    right: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  message: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  undoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  undoText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
