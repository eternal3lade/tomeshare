import {
  getDocument,
  GlobalWorkerOptions,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import { readFlow } from "./flow.mjs";

export async function fileFlow(data, workerSrc, onPage) {
  GlobalWorkerOptions.workerSrc = workerSrc;
  const task = getDocument({
    data,
    isEvalSupported: false,
    useSystemFonts: true,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    return (await readFlow(doc, { onPage })).flow;
  } finally {
    await task.destroy();
  }
}
