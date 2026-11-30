import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Switch, View } from 'react-native';

import { BudgetMeter } from '@/components/money/BudgetMeter';
import { ExpenseForm } from '@/components/money/ExpenseForm';
import { CATEGORY_ICONS, ExpenseRow } from '@/components/money/ExpenseRow';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconTile } from '@/components/ui/IconTile';
import { OptionsSheet } from '@/components/ui/OptionsSheet';
import { Screen } from '@/components/ui/Screen';
import { Sheet } from '@/components/ui/Sheet';
import { TextField } from '@/components/ui/TextField';
import { Txt } from '@/components/ui/Typography';
import { clearBudget, deleteExpense, getBudget, listExpenses, setBudget } from '@/db/repositories/money';
import { useAsyncData } from '@/hooks/useAsyncData';
import { hapticWarning } from '@/services/haptics';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';
import type { DateKey, Expense, ExpenseCategory } from '@/types';
import { addDays, isValidDateKey, relativeDayLabel } from '@/utils/dates';
import { currencySymbol, formatMoney, parseAmount } from '@/utils/format';

export default function MoneyScreen() {
  const theme = useTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const { settings, today, bumpData, updateSettings } = useApp();
  const params = useLocalSearchParams<{ add?: string; date?: string }>();

  const [date, setDate] = useState<DateKey>(today);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [menuExpense, setMenuExpense] = useState<Expense | null>(null);
  const [budgetOpen, setBudgetOpen] = useState(false);

  useEffect(() => {
    if (params.date && isValidDateKey(params.date)) setDate(params.date);
  }, [params.date]);

  useEffect(() => {
    if (params.add === '1') {
      setEditing(null);
      setFormOpen(true);
      router.setParams({ add: '' });
    }
  }, [params.add, router]);

  const { data } = useAsyncData(async () => {
    const [expenses, budgetRow] = await Promise.all([listExpenses(db, date), getBudget(db, date)]);
    return { expenses, budgetRow };
  }, [date]);

  const expenses = data?.expenses ?? [];
  const spent = expenses.reduce((acc, e) => acc + e.amount, 0);
  const budget = data?.budgetRow ? (data.budgetRow.budget_amount > 0 ? data.budgetRow.budget_amount : null) : settings.default_daily_budget > 0 ? settings.default_daily_budget : null;
  const currency = settings.currency_code;

  const byCategory = useMemo(() => {
    const map = new Map<ExpenseCategory, number>();
    expenses.forEach((e) => map.set(e.category, (map.get(e.category) ?? 0) + e.amount));
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [expenses]);

  const confirmDelete = (expense: Expense) => {
    hapticWarning();
    Alert.alert('Delete expense?', `${formatMoney(expense.amount, currency)} · ${expense.description || expense.category}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { await deleteExpense(db, expense.id); bumpData(); } },
    ]);
  };

  return (
    <Screen tabBarInset>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View>
          <Txt variant="display">Expenses</Txt>
          <Txt variant="label" tone="secondary">
            A budget for each day, every spend logged
          </Txt>
        </View>
        <IconButton icon="plus" onPress={() => { setEditing(null); setFormOpen(true); }} accessibilityLabel="Log expense" background={theme.colors.accent} color={theme.colors.onAccent} bordered={false} />
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="chevron-left" size={36} onPress={() => setDate(addDays(date, -1))} accessibilityLabel="Previous day" />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt variant="heading">{relativeDayLabel(date, today)}</Txt>
          {date !== today ? <Chip label="Today" small onPress={() => setDate(today)} /> : null}
        </View>
        <IconButton icon="chevron-right" size={36} onPress={() => setDate(addDays(date, 1))} accessibilityLabel="Next day" />
      </View>

      <BudgetMeter budget={budget} spent={spent} currency={currency} onEditBudget={() => setBudgetOpen(true)} />

      {byCategory.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {byCategory.map(([category, amount]) => (
            <Chip key={category} label={`${category} ${formatMoney(amount, currency, { compact: true })}`} icon={CATEGORY_ICONS[category]} small />
          ))}
        </View>
      ) : null}

      {expenses.length === 0 ? (
        <EmptyState icon="credit-card" title="Nothing spent yet" body="Log each expense with what it was for. The meter above fills as you go." actionLabel="Log expense" onAction={() => { setEditing(null); setFormOpen(true); }} compact />
      ) : (
        <View style={{ gap: 8 }}>
          {expenses.map((e) => (
            <ExpenseRow key={e.id} expense={e} currency={currency} onPress={() => { setEditing(e); setFormOpen(true); }} onLongPress={() => setMenuExpense(e)} />
          ))}
        </View>
      )}

      <Card padding={14} radius={theme.radius.cardSm}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <IconTile name="pie-chart" size={40} iconSize={16} background={theme.colors.surfaceAlt} bordered={false} />
          <View style={{ flex: 1 }}>
            <Txt variant="bodyStrong">Trends & history</Txt>
            <Txt variant="caption" tone="tertiary">
              Weekly and monthly spending vs budget
            </Txt>
          </View>
          <Button label="Insights" size="sm" variant="secondary" onPress={() => router.push('/(tabs)/insights')} />
        </View>
      </Card>

      <ExpenseForm visible={formOpen} onClose={() => setFormOpen(false)} onSaved={() => bumpData()} date={date} currency={currency} expense={editing} />
      <OptionsSheet
        visible={!!menuExpense}
        onClose={() => setMenuExpense(null)}
        title={menuExpense ? formatMoney(menuExpense.amount, currency) : undefined}
        subtitle={menuExpense?.description}
        options={
          menuExpense
            ? [
                { key: 'edit', label: 'Edit expense', icon: 'edit-2', onPress: () => { setEditing(menuExpense); setFormOpen(true); } },
                { key: 'delete', label: 'Delete expense', icon: 'trash-2', destructive: true, onPress: () => confirmDelete(menuExpense) },
              ]
            : []
        }
      />
      <BudgetSheet
        visible={budgetOpen}
        onClose={() => setBudgetOpen(false)}
        date={date}
        today={today}
        currency={currency}
        current={data?.budgetRow?.budget_amount ?? null}
        defaultBudget={settings.default_daily_budget}
        onSaved={async (amount, asDefault) => {
          if (amount > 0) await setBudget(db, date, amount, currency);
          else await clearBudget(db, date);
          if (asDefault) await updateSettings({ default_daily_budget: amount });
          bumpData();
        }}
      />
    </Screen>
  );
}

function BudgetSheet({
  visible,
  onClose,
  date,
  today,
  currency,
  current,
  defaultBudget,
  onSaved,
}: {
  visible: boolean;
  onClose: () => void;
  date: DateKey;
  today: DateKey;
  currency: string;
  current: number | null;
  defaultBudget: number;
  onSaved: (amount: number, asDefault: boolean) => Promise<void>;
}) {
  const theme = useTheme();
  const [amount, setAmount] = useState('');
  const [asDefault, setAsDefault] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setAmount(current !== null && current > 0 ? String(current) : defaultBudget > 0 ? String(defaultBudget) : '');
    setAsDefault(false);
  }, [visible, current, defaultBudget]);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={`Budget · ${relativeDayLabel(date, today)}`}
      footer={
        <Button
          label="Save budget"
          size="lg"
          fullWidth
          onPress={async () => {
            await onSaved(parseAmount(amount), asDefault);
            onClose();
          }}
        />
      }
    >
      <TextField label={`Amount for this day (${currencySymbol(currency)})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" autoFocus hint="Leave empty to remove the budget for this day." />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: theme.colors.surface, borderRadius: theme.radius.cardSm, padding: 14, borderWidth: 1, borderColor: theme.colors.border }}>
        <View style={{ flex: 1 }}>
          <Txt variant="bodyStrong">Use as default</Txt>
          <Txt variant="caption" tone="tertiary">
            Pre-fills every day without its own budget{defaultBudget > 0 ? ` (now ${formatMoney(defaultBudget, currency)})` : ''}
          </Txt>
        </View>
        <Switch value={asDefault} onValueChange={setAsDefault} trackColor={{ true: theme.colors.accent, false: theme.colors.border }} thumbColor="#FFFFFF" />
      </View>
    </Sheet>
  );
}
