import { useEffect, useRef, useState } from 'react';
import * as signalR from '@microsoft/signalr';
import { apiFetch, getToken } from './api';

export interface NewPurchaseRequestNotification {
  id: string;
  prNumber: string;
  clientName: string;
  itemCount: number;
  source: string;
  quotationNumber?: string;
}

// Database-backed notification (see backend UserNotification entity).
export interface UserNotificationItem {
  id: number;
  type: string;
  title: string;
  details?: string | null;
  // Optional in-app destination (relative SPA route). When present the header
  // dropdown renders the entry as a link that navigates there on click.
  linkUrl?: string | null;
  isRead: boolean;
  createdAt: string;
}

// Connects to the backend NotificationHub (only while `enabled`) and surfaces:
// - the most recent "NewPurchaseRequest" broadcast (purchasing side popup)
// - persisted role notifications: fetched from the DB on load so they survive
//   refreshes/offline periods, with live "UserNotification" pushes merged in.
export function useNotificationHub(enabled: boolean) {
  const [notification, setNotification] = useState<NewPurchaseRequestNotification | null>(null);
  const [userNotifications, setUserNotifications] = useState<UserNotificationItem[]>([]);
  const [connectionState, setConnectionState] = useState<'connecting' | 'connected' | 'reconnecting' | 'disconnected'>('disconnected');
  const connectionRef = useRef<signalR.HubConnection | null>(null);

  useEffect(() => {
    if (!enabled) { setConnectionState('disconnected'); return; }
    let disposed = false;
    setConnectionState('connecting');

    // Load what's already stored (missed-while-offline notifications included).
    (async () => {
      try {
        const res = await apiFetch('/api/notifications');
        if (res.ok) {
          const data = await res.json();
          setUserNotifications(Array.isArray(data) ? data : []);
        }
      } catch (err) {
        console.error('Failed to load notifications:', err);
      }
    })();

    const connection = new signalR.HubConnectionBuilder()
      .withUrl('/hubs/notifications', {
        accessTokenFactory: () => getToken() || ''
      })
      .withAutomaticReconnect()
      .build();

    const refreshOperations = () => window.dispatchEvent(new Event('converge:tech-operations'));
    connection.on('TechOperationsChanged', refreshOperations);
    connection.onreconnecting(() => { if (!disposed) setConnectionState('reconnecting'); });
    connection.onreconnected(() => { if (!disposed) { setConnectionState('connected'); refreshOperations(); } });
    connection.onclose(() => { if (!disposed) setConnectionState('disconnected'); });

    connection.on('NewPurchaseRequest', (payload: NewPurchaseRequestNotification) => {
      setNotification(payload);
    });

    connection.on('UserNotification', (payload: UserNotificationItem) => {
      setUserNotifications((prev) =>
        prev.some((n) => n.id === payload.id) ? prev : [payload, ...prev]
      );
    });

    // Started a tick later: in dev, React StrictMode mounts this effect twice
    // and cleans up the first mount synchronously, so its start is cancelled
    // here instead of being aborted mid-negotiation (which SignalR's own logger
    // reports as a console error on every page load).
    const startTimer = window.setTimeout(() => {
      connection.start().then(() => { if (!disposed) { setConnectionState('connected'); refreshOperations(); } }).catch((err) => {
        if (!disposed) setConnectionState('disconnected');
        // Leaving the page (or logging out) mid-negotiation aborts the start;
        // that isn't a real failure, so don't shout about it.
        const aborted =
          err?.name === 'AbortError' || /stopped during negotiation|abort/i.test(err?.message ?? '');
        if (!aborted) {
          console.error('SignalR connection failed:', err);
        }
      });
    }, 0);

    connectionRef.current = connection;

    return () => {
      disposed = true;
      window.clearTimeout(startTimer);
      connection.stop();
      connectionRef.current = null;
    };
  }, [enabled]);

  const clearNotification = () => setNotification(null);

  const unreadCount = userNotifications.filter((n) => !n.isRead).length;

  // Optimistically flips everything to read, then persists.
  const markAllRead = async () => {
    setUserNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    try {
      await apiFetch('/api/notifications/mark-read', { method: 'PUT' });
    } catch (err) {
      console.error('Failed to mark notifications read:', err);
    }
  };

  /* Mark ONE notification read. Opening a single entry used to call
     markAllRead, which cleared the badge for everything the user hadn't looked
     at — the API had no per-notification endpoint until now.

     Negative ids are the synthetic "delivery today" reminders the server
     recomputes on each load rather than storing. They have no row to update, so
     they're flipped locally and no request is sent. */
  const markOneRead = async (id: number) => {
    setUserNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
    );
    if (id < 0) return;
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'PUT' });
    } catch (err) {
      console.error('Failed to mark notification read:', err);
    }
  };

  return {
    connectionState,
    notification,
    clearNotification,
    userNotifications,
    unreadCount,
    markAllRead,
    markOneRead
  };
}
