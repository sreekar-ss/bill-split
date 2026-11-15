"use client";

import { createContext, useContext } from "react";
import type { PersonStatus } from "@/lib/utils/person";

export interface FriendPick {
  id: string;
  name: string;
  email: string;
  status?: PersonStatus | null;
  /** ISO time you last split something with them (or became friends): the picker lists recent people first. */
  lastSharedAt?: string;
}

/** The signed-in person's friends (from the app layout), for picking people instead of typing emails. */
export const FriendsContext = createContext<FriendPick[]>([]);

export function useMyFriends(): FriendPick[] {
  return useContext(FriendsContext);
}
