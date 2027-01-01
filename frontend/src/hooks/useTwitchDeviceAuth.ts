import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type TwitchIntegrationStatus } from '../lib/api';

export interface TwitchDeviceAuthSession {
  user_code: string;
  verification_uri: string;
  interval: number;
}

interface Options {
  onConnected: (status: TwitchIntegrationStatus) => void | Promise<void>;
  onError: (message: string) => void;
}

export function useTwitchDeviceAuth({ onConnected, onError }: Options) {
  const [deviceAuth, setDeviceAuth] = useState<TwitchDeviceAuthSession | null>(null);
  const [connecting, setConnecting] = useState(false);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onConnectedRef = useRef(onConnected);
  const onErrorRef = useRef(onError);
  onConnectedRef.current = onConnected;
  onErrorRef.current = onError;

  const stopPoll = useCallback(() => {
    if (pollTimer.current) {
      clearTimeout(pollTimer.current);
      pollTimer.current = null;
    }
  }, []);

  useEffect(() => () => stopPoll(), [stopPoll]);

  const schedulePoll = useCallback(
    (intervalSec: number) => {
      stopPoll();
      pollTimer.current = setTimeout(() => {
        void (async () => {
          try {
            const result = await api.pollTwitchDeviceAuth();
            if (result.status === 'connected') {
              stopPoll();
              setDeviceAuth(null);
              await onConnectedRef.current(result);
              return;
            }
            if (result.status === 'error') {
              stopPoll();
              setDeviceAuth(null);
              onErrorRef.current(result.message);
              return;
            }
            const nextInterval =
              result.status === 'slow_down' ? result.interval : intervalSec;
            schedulePoll(nextInterval);
          } catch (err) {
            stopPoll();
            setDeviceAuth(null);
            onErrorRef.current(err instanceof Error ? err.message : String(err));
          }
        })();
      }, intervalSec * 1000);
    },
    [stopPoll],
  );

  const start = useCallback(async () => {
    setConnecting(true);
    try {
      const started = await api.startTwitchDeviceAuth();
      setDeviceAuth({
        user_code: started.user_code,
        verification_uri: started.verification_uri,
        interval: started.interval,
      });
      schedulePoll(started.interval);
    } catch (err) {
      onErrorRef.current(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  }, [schedulePoll]);

  const cancel = useCallback(() => {
    stopPoll();
    setDeviceAuth(null);
  }, [stopPoll]);

  return { deviceAuth, connecting, start, cancel };
}
