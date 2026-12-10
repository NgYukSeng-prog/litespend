import { Alert, Platform } from 'react-native';

/**
 * Cross-platform alert helper.
 * `Alert.alert` is a no-op in `react-native-web`; use `window.alert` on web so feedback is never silent.
 */
export function notify(title: string, message: string): void {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(`${title}\n\n${message}`);
    return;
  }
  Alert.alert(title, message);
}

/**
 * Cross-platform destructive confirmation dialog.
 */
export function confirmAction(
  title: string,
  message: string,
  onConfirm: () => void
): void {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    if (window.confirm(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Confirm', style: 'destructive', onPress: onConfirm },
  ]);
}
