"use client";

import { createContext, useContext } from "react";
import type { QueuedExpense } from "@/lib/pwa/offline-queue";
import type { ExpenseDetail } from "@/lib/server/expenses";

/** An Apple Pay purchase from "To split", to turn into an expense (see lib/server/charges.ts). */
export interface ChargePreset {
  id: string;
  /** Null when it can't be used as is (unreadable, or in another currency than the group's). */
  amountCents: number | null;
  description: string;
  /** yyyy-mm-dd, the day it was paid on this device. */
  date: string;
  /** Shown above the form, e.g. why the amount is missing. */
  note?: string;
}

export interface AddExpensePreset {
  groupId?: string;
  friendId?: string;
  charge?: ChargePreset;
  /** Reopen an expense saved on this device (one the server refused), to fix and save it. */
  draft?: QueuedExpense;
}

export interface AddExpenseApi {
  /** Open the add-expense sheet, optionally pre-selecting a group or friend. */
  openAddExpense: (preset?: AddExpensePreset) => void;
  /** Open the same sheet in edit mode for an existing expense. */
  openEditExpense: (expense: ExpenseDetail) => void;
  /** False when the user has no groups or friends yet (nothing to split with). */
  canAddExpense: boolean;
}

export const AddExpenseContext = createContext<AddExpenseApi | null>(null);

export function useAddExpense(): AddExpenseApi {
  const ctx = useContext(AddExpenseContext);
  if (!ctx) throw new Error("useAddExpense must be used inside <AppShell>");
  return ctx;
}
