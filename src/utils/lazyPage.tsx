import { ComponentType, lazy } from "react";

// A lazy page that can also be fetched ahead of time. Once its code is in, it renders
// directly instead of through Suspense, which would otherwise hold the page back for a
// moment on every first visit even when the code is already loaded.
export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>) {
  let loaded: ComponentType<P> | null = null;
  let pending: Promise<ComponentType<P>> | null = null;

  const preload = () => {
    pending ??= load().then((component) => (loaded = component));
    pending.catch(() => (pending = null));
    return pending;
  };

  const Lazy = lazy(() => preload().then((component) => ({ default: component })));

  function Page(props: P) {
    const Component = loaded ?? Lazy;
    return <Component {...props} />;
  }

  return Object.assign(Page, { preload });
}
