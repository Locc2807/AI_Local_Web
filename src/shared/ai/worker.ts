import { WebWorkerMLCEngineHandler } from '@mlc-ai/web-llm';

// Chạy LLM trong Web Worker để không chặn UI thread.
const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg: MessageEvent) => handler.onmessage(msg);
