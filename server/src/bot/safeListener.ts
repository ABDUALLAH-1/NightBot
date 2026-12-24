/**
 * Wraps an async event listener so a rejected promise is logged instead of becoming an
 * unhandled rejection (which would stop the Node process).
 */
export function safeListener<A extends unknown[]>(
  name: string,
  fn: (...args: A) => Promise<unknown>
): (...args: A) => void {
  return (...args: A) => {
    fn(...args).catch((err) => console.error(`[NightBot] ${name} handler error:`, err));
  };
}
