"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";

interface ItemConversationSelection {
  selectedParticipantId: string | null;
  focusRequest: number;
  selectParticipant: (participantId: string | null, focus?: boolean) => void;
}

const ItemConversationContext =
  createContext<ItemConversationSelection | null>(null);

export function ItemConversationProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [selectedParticipantId, setSelectedParticipantId] = useState<
    string | null
  >(null);
  const [focusRequest, setFocusRequest] = useState(0);

  const selectParticipant = useCallback(
    (participantId: string | null, focus = false) => {
      setSelectedParticipantId(participantId);
      if (focus) {
        setFocusRequest((current) => current + 1);
      }
    },
    [],
  );

  const value = useMemo(
    () => ({ selectedParticipantId, focusRequest, selectParticipant }),
    [focusRequest, selectedParticipantId, selectParticipant],
  );

  return (
    <ItemConversationContext.Provider value={value}>
      {children}
    </ItemConversationContext.Provider>
  );
}

export function useItemConversationSelection() {
  const selection = useContext(ItemConversationContext);
  if (!selection) {
    throw new Error(
      "Lost & Found conversation components require ItemConversationProvider",
    );
  }
  return selection;
}
