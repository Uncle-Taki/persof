import { useCallback, useEffect, useRef, useState } from "react";

function sameDependencies(a: unknown[], b: unknown[]) {
  return a.length === b.length && a.every((dep, i) => Object.is(dep, b[i]));
}

export function useResource<T>(
  load: () => Promise<T>,
  dependencies: unknown[],
  enabled = true,
) {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(false);
  const generation = useRef(0);
  // Data is only current for the dependencies that produced it. When the query
  // or the authenticated identity changes, the old value must not render.
  const valueDependencies = useRef<unknown[] | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const id = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      const result = await load();
      if (id === generation.current) {
        valueDependencies.current = dependencies.slice();
        setValue(result);
      }
    } catch (e) {
      if (id === generation.current) {
        setError(e instanceof Error ? e : new Error(String(e)));
      }
    } finally {
      if (id === generation.current) {
        setLoading(false);
      }
    }
  }, dependencies.concat(enabled));

  useEffect(() => {
    if (!enabled) {
      valueDependencies.current = null;
      setValue(null);
      return;
    }
    void refresh();
    return () => {
      generation.current++;
    };
  }, [refresh, enabled]);

  const current =
    valueDependencies.current === null ||
    sameDependencies(valueDependencies.current, dependencies);
  const currentValue = current ? value : null;

  return {
    value: currentValue,
    error,
    loading: loading && currentValue === null,
    isRefreshing: loading && currentValue !== null,
    refresh,
  };
}
