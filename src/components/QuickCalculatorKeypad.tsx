import React, { useCallback } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Check, Delete } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../theme/ThemeContext';

interface QuickCalculatorKeypadProps {
  expression: string;
  onChangeExpression: (next: string) => void;
  onDone?: () => void;
}

/**
 * Safely evaluate a simple arithmetic expression containing digits, decimals, and + - * / operators.
 * Returns null if invalid or incomplete.
 */
export function evaluateCalculatorExpression(raw: string): number | null {
  const cleaned = raw.replace(/×/g, '*').replace(/÷/g, '/').replace(/\s+/g, '');
  if (!cleaned || !/^[0-9.+\-*/]+$/.test(cleaned)) return null;

  const tokens: Array<number | string> = [];
  let numBuf = '';
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      numBuf += ch;
    } else if ('+-*/'.includes(ch)) {
      if (numBuf) {
        const parsed = Number(numBuf);
        if (!Number.isFinite(parsed)) return null;
        tokens.push(parsed);
        numBuf = '';
      } else if (tokens.length === 0 && ch === '-') {
        numBuf = '-';
        continue;
      } else {
        return null;
      }
      tokens.push(ch);
    }
  }
  if (numBuf) {
    const parsed = Number(numBuf);
    if (!Number.isFinite(parsed)) return null;
    tokens.push(parsed);
  }
  if (tokens.length === 0 || typeof tokens[tokens.length - 1] !== 'number') {
    return null;
  }

  const pass1: Array<number | string> = [tokens[0]];
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i];
    const rhs = tokens[i + 1] as number;
    if (op === '*' || op === '/') {
      const lhs = pass1.pop() as number;
      if (op === '/' && rhs === 0) return null;
      pass1.push(op === '*' ? lhs * rhs : lhs / rhs);
    } else {
      pass1.push(op, rhs);
    }
  }

  let total = pass1[0] as number;
  for (let i = 1; i < pass1.length; i += 2) {
    const op = pass1[i];
    const rhs = pass1[i + 1] as number;
    total = op === '+' ? total + rhs : total - rhs;
  }

  if (!Number.isFinite(total)) return null;
  return Math.round(total * 100) / 100;
}

const ROWS = [
  ['7', '8', '9', '÷'],
  ['4', '5', '6', '×'],
  ['1', '2', '3', '-'],
  ['.', '0', '⌫', '+'],
] as const;

export function QuickCalculatorKeypad({
  expression,
  onChangeExpression,
  onDone,
}: QuickCalculatorKeypadProps) {
  const { theme } = useTheme();

  const handlePress = useCallback(
    (key: string) => {
      void Haptics.selectionAsync().catch(() => {});
      if (key === 'C') {
        onChangeExpression('');
        return;
      }
      if (key === '⌫') {
        onChangeExpression(expression.slice(0, -1));
        return;
      }
      if (key === '=') {
        const result = evaluateCalculatorExpression(expression);
        if (result !== null && result >= 0) {
          onChangeExpression(String(result));
        }
        return;
      }

      const isOp = ['+', '-', '×', '÷'].includes(key);
      const lastChar = expression.slice(-1);
      if (isOp) {
        if (!expression) return;
        if (['+', '-', '×', '÷'].includes(lastChar)) {
          onChangeExpression(expression.slice(0, -1) + key);
          return;
        }
      }
      if (key === '.') {
        const lastSegment = expression.split(/[+\-×÷]/).pop() ?? '';
        if (lastSegment.includes('.')) return;
      }

      onChangeExpression(expression + key);
    },
    [expression, onChangeExpression]
  );

  const hasOperator = /[+\-×÷]/.test(expression);

  return (
    <View
      style={[
        styles.dock,
        {
          backgroundColor: theme.colors.surfaceMuted,
          borderTopColor: theme.colors.border,
        },
      ]}
    >
      {/* Keyboard Header Strip */}
      <View style={styles.topStrip}>
        <Pressable
          onPress={() => handlePress('C')}
          style={[styles.stripBtn, { backgroundColor: theme.colors.surface }]}
        >
          <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.danger }}>
            Clear
          </Text>
        </Pressable>

        <Text style={{ fontSize: 11, fontWeight: '700', color: theme.colors.textMuted }}>
          Calculator Keyboard
        </Text>

        {hasOperator ? (
          <Pressable
            onPress={() => handlePress('=')}
            style={[styles.stripBtn, { backgroundColor: theme.colors.accent }]}
          >
            <Check size={13} color={theme.colors.accentText} />
            <Text style={{ fontSize: 12, fontWeight: '800', color: theme.colors.accentText }}>
              = Apply
            </Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={onDone}
            style={[styles.stripBtn, { backgroundColor: theme.colors.surface }]}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.accent }}>
              Hide
            </Text>
          </Pressable>
        )}
      </View>

      {/* 4x4 Compact Phone Keypad Grid */}
      {ROWS.map((row, rowIdx) => (
        <View key={rowIdx} style={styles.row}>
          {row.map((key) => {
            const isOp = ['+', '-', '×', '÷'].includes(key);
            return (
              <Pressable
                key={key}
                onPress={() => handlePress(key)}
                style={({ pressed }) => [
                  styles.key,
                  {
                    backgroundColor: isOp ? theme.colors.accentSoft : theme.colors.surface,
                    borderRadius: theme.radii.input,
                    opacity: pressed ? 0.65 : 1,
                  },
                ]}
              >
                {key === '⌫' ? (
                  <Delete size={19} color={theme.colors.textPrimary} />
                ) : (
                  <Text
                    style={[
                      styles.keyText,
                      { color: isOp ? theme.colors.accent : theme.colors.textPrimary },
                    ]}
                  >
                    {key}
                  </Text>
                )}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {
    borderTopWidth: 1,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 6,
  },
  topStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginBottom: 2,
  },
  stripBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  row: {
    flexDirection: 'row',
    gap: 6,
  },
  key: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: {
    fontSize: 19,
    fontWeight: '600',
  },
});
