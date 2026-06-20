import { useEffect, useRef, useState } from "react";

export function useRefetchIndicator(isFetching: boolean, isLoading: boolean): boolean {
  const prevFetching = useRef(false);
  const hasLoadedOnce = useRef(false);
  const [justRefetched, setJustRefetched] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (isLoading) {
      prevFetching.current = isFetching;
      return;
    }

    if (!hasLoadedOnce.current) {
      hasLoadedOnce.current = true;
      prevFetching.current = isFetching;
      return;
    }

    if (prevFetching.current && !isFetching) {
      setJustRefetched(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setJustRefetched(false), 2000);
    }
    prevFetching.current = isFetching;
  }, [isFetching, isLoading]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return justRefetched;
}
