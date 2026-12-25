/** emitter.mjs — 极简发布订阅，零 DOM。用于把状态与视图彻底解耦。 */

export function createEmitter(initialState) {
  let state = initialState;
  const listeners = new Set();

  function get() {
    return state;
  }

  function set(patch) {
    const next = typeof patch === 'function' ? patch(state) : { ...state, ...patch };
    if (Object.is(next, state)) return;
    const prev = state;
    state = next;
    for (const fn of Array.from(listeners)) {
      try {
        fn(state, prev);
      } catch (err) {
        // 单个订阅者异常不波及其余订阅者
        if (typeof console !== 'undefined') console.error('[core] subscriber error', err);
      }
    }
  }

  function subscribe(fn, immediate = true) {
    listeners.add(fn);
    if (immediate) {
      try { fn(state, state); } catch (err) { if (typeof console !== 'undefined') console.error('[core] subscriber error', err); }
    }
    return () => listeners.delete(fn);
  }

  return { get, set, subscribe };
}
