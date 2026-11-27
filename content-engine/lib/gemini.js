import { readFile, stat } from "node:fs/promises";
import { basename } from "node:path";
import { reviewPrompt, uploadBytes, ask as askApi, mimeOf, geminiKey, geminiModel, DEFAULT_MODEL } from "../../src/lib/geminiApi.js";

export { reviewPrompt, DEFAULT_MODEL };
export const configured = (env = process.env) => !!geminiKey(env);

export async function uploadFile(path, { key = geminiKey(process.env), fetchImpl = fetch, waitMs, maxWaits } = {}) {
  const size = (await stat(path)).size;
  return uploadBytes({ key, body: await readFile(path), size, mimeType: mimeOf(path), name: basename(path), fetchImpl, waitMs, maxWaits });
}

export const ask = (files, prompt, { key = geminiKey(process.env), model = geminiModel(process.env), schema = null, fetchImpl = fetch } = {}) =>
  askApi(files, prompt, { key, model, schema, fetchImpl });
