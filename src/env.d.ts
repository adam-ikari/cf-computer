interface Env {
  Tester: DurableObjectNamespace<import("./tester.js").Tester>;
  LOADER: WorkerLoader;
  AI?: Ai;
  ENABLE_CONTAINER: string;
}
