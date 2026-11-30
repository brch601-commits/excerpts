import { useSQLiteContext } from 'expo-sqlite';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Sheet } from '@/components/ui/Sheet';
import { TextField } from '@/components/ui/TextField';
import { Txt } from '@/components/ui/Typography';
import { addExpense, updateExpense } from '@/db/repositories/money';
import { EXPENSE_CATEGORIES, type DateKey, type Expense, type ExpenseCategory } from '@/types';
import { formatDayLabel } from '@/utils/dates';
import { currencySymbol, parseAmount } from '@/utils/format';

interface ExpenseFormProps {
  visible: boolean;
  onClose: () => void;
  onSaved: () => void;
  date: DateKey;
  currency: string;
  expense?: Expense | null;
}

export function ExpenseForm({ visible, onClose, onSaved, date, currency, expense }: ExpenseFormProps) {
  const db = useSQLiteContext();
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('Food');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    if (expense) {
      setAmount(String(expense.amount));
      setDescription(expense.description);
      setCategory(expense.category);
    } else {
      setAmount('');
      setDescription('');
      setCategory('Food');
    }
  }, [visible, expense]);

  const save = async () => {
    const value = parseAmount(amount);
    if (value <= 0) {
      setError('Enter an amount greater than zero.');
      return;
    }
    setSaving(true);
    try {
      if (expense) {
        await updateExpense(db, expense.id, { amount: value, description, category });
      } else {
        await addExpense(db, { date, amount: value, description, category });
      }
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the expense.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={expense ? 'Edit expense' : 'Log expense'}
      footer={<Button label={expense ? 'Save changes' : 'Add expense'} onPress={save} loading={saving} size="lg" fullWidth />}
    >
      <Txt variant="label" tone="secondary" style={{ marginTop: -6 }}>
        {formatDayLabel(date)}
      </Txt>
      <TextField
        label={`Amount (${currencySymbol(currency)})`}
        value={amount}
        onChangeText={setAmount}
        placeholder="0.00"
        keyboardType="decimal-pad"
        autoFocus={!expense}
        error={error ?? undefined}
      />
      <TextField label="What was it for?" value={description} onChangeText={setDescription} placeholder="Lunch, bus fare, data bundle…" />
      <View style={{ gap: 8 }}>
        <Txt variant="label" tone="secondary">
          Category
        </Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {EXPENSE_CATEGORIES.map((c) => (
            <Chip key={c} label={c} selected={category === c} onPress={() => setCategory(c)} />
          ))}
        </View>
      </View>
    </Sheet>
  );
}
