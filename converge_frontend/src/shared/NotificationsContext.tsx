import { createContext, useContext } from 'react';
import type { useNotificationHub } from './useNotificationHub';

/* The live notification state, shared below the layout.

   ERPLayout owns the SignalR connection (one per session, whatever page is
   open) and provides what useNotificationHub returns. Pages read it from here
   instead of opening a second connection - the CRM notification rail is the
   first consumer, and it has to show exactly the same read/unread state as the
   menu's Notifications drawer, which only works if both read one copy. */
export type NotificationsState = ReturnType<typeof useNotificationHub>;

export const NotificationsContext = createContext<NotificationsState | null>(null);

export function useNotifications(): NotificationsState {
  const value = useContext(NotificationsContext);
  if (!value) {
    throw new Error('useNotifications must be used inside ERPLayout');
  }
  return value;
}
