// Symbol.dispose, Symbol.asyncDispose, and `using` are available on Node.js 22.
// DisposableStack, AsyncDisposableStack, and SuppressedError shipped in
// Node.js 24, so they stay undeclared under engines `>=22.12.0`.

interface SymbolConstructor {
  readonly dispose: unique symbol;
  readonly asyncDispose: unique symbol;
}

interface Disposable {
  [Symbol.dispose](): void;
}

interface AsyncDisposable {
  [Symbol.asyncDispose](): PromiseLike<void>;
}

interface IteratorObject<T, TReturn, TNext> {
  [Symbol.dispose](): void;
}

interface AsyncIteratorObject<T, TReturn, TNext> {
  [Symbol.asyncDispose](): PromiseLike<void>;
}
