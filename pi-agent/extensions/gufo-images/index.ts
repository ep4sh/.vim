/**
 * Gufo Images — Qwen-Image image generation for pi, driven by models.json.
 *
 * Pi's models.json loader drops the model `type` field, so image models can
 * only be registered from an extension. This extension closes the loop: it
 * reads models.json at startup and registers every provider whose models are
 * all of `type: "image"` as a real image provider, speaking gufo's
 * OpenAI-compatible Images API (/v1/images/generations and /images/edits).
 *
 * Source of truth is models.json, e.g.:
 *
 *   "gufo-images": {
 *     "baseUrl": "http://localhost:9932/v1",
 *     "apiKey": "none",
 *     "models": [
 *       { "id": "Qwen-Image-2.1", "type": "image", "api": "gufo-images", ... }
 *     ]
 *   }
 *
 * Adding Qwen-Image-2.1-Turbo later is a models.json edit only — no code
 * change. Start the server first with `gufo_qwen_image_21` from gufo.run.
 *
 * Usage from codemode:
 *   const painter = await models.getModelOfType("image", "gufo-images", "Qwen-Image-2.1");
 *   const result = await models.generateImages(painter, {
 *     input: [{ type: "text", text: "A red ceramic teapot on a wooden table" }],
 *   });
 *   for (const block of result.output) if (block.type === "image") image(block);
 *
 * Reference images in `input` switch the request to /v1/images/edits; the
 * prompt refers to them in upload order.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const IMAGE_API = "gufo-images";
const DEFAULT_BASE_URL = "http://localhost:9932/v1";

type ImageBlock = { type: "image"; data: string; mimeType: string };

type TextBlock = { type: "text"; text: string };
type ReferenceBlock = { type: "image"; data: string; mimeType: string };

type GenerateImagesContext = { input: Array<TextBlock | ReferenceBlock> };
type GenerateImagesOptions = {
	aspectRatio?: string;
	size?: string;
	signal?: AbortSignal;
	maxRetries?: number;
};

type ImageModel = {
	id: string;
	api: string;
	provider: string;
	baseUrl?: string;
};

type ImageResult = {
	api: string;
	provider: string;
	model: string;
	output: ImageBlock[];
	stopReason: "stop" | "error" | "aborted";
	timestamp: number;
	errorMessage?: string;
};

type ModelDefinition = {
	id?: string;
	type?: string;
	api?: string;
	[name: string]: unknown;
};

type ProviderConfig = {
	name?: string;
	baseUrl?: string;
	apiKey?: string;
	models?: ModelDefinition[];
};

function errorResult(model: ImageModel, message: string, aborted = false): ImageResult {
	return {
		api: model.api,
		provider: model.provider,
		model: model.id,
		output: [],
		stopReason: aborted ? "aborted" : "error",
		errorMessage: message,
		timestamp: Date.now(),
	};
}

function parseImages(body: unknown): ImageBlock[] {
	if (typeof body !== "object" || body === null) return [];
	const data = (body as { data?: unknown }).data;
	if (!Array.isArray(data)) return [];
	const images: ImageBlock[] = [];
	for (const item of data) {
		if (typeof item !== "object" || item === null) continue;
		const entry = item as { b64_json?: unknown; mime_type?: unknown };
		if (typeof entry.b64_json === "string" && entry.b64_json.length > 0) {
			const mimeType =
				typeof entry.mime_type === "string" && entry.mime_type.length > 0
					? entry.mime_type
					: "image/png";
			images.push({ type: "image", data: entry.b64_json, mimeType });
		}
	}
	return images;
}

async function generateImages(
	model: ImageModel,
	context: GenerateImagesContext,
	options?: GenerateImagesOptions,
): Promise<ImageResult> {
	const base = (model.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");

	const texts: string[] = [];
	const references: ReferenceBlock[] = [];
	for (const item of context.input) {
		if (item.type === "text") texts.push(item.text);
		else references.push(item);
	}
	const prompt = texts.join("\n\n").trim();
	if (!prompt) throw new Error("Image generation requires a text prompt");

	let response: Response;
	try {
		if (references.length > 0) {
			// Editing: multipart upload; gufo refers to references in upload order.
			const form = new FormData();
			form.set("model", model.id);
			form.set("prompt", prompt);
			if (options?.size) form.set("size", options.size);
			references.forEach((ref, index) => {
				const bytes = Buffer.from(ref.data, "base64");
				form.append(
					"image[]",
					new Blob([bytes], { type: ref.mimeType }),
					`reference-${index + 1}`,
				);
			});
			response = await fetch(`${base}/images/edits`, {
				method: "POST",
				body: form,
				signal: options?.signal,
			});
		} else {
			response = await fetch(`${base}/images/generations`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					model: model.id,
					prompt,
					...(options?.size ? { size: options.size } : {}),
				}),
				signal: options?.signal,
			});
		}
	} catch (error) {
		const aborted = options?.signal?.aborted === true;
		const detail = error instanceof Error ? error.message : String(error);
		return errorResult(
			model,
			aborted ? "aborted" : `gufo images request failed: ${detail}`,
			aborted,
		);
	}

	let body: unknown;
	try {
		body = await response.json();
	} catch {
		body = undefined;
	}

	if (!response.ok) {
		const errorBody = body as { error?: { message?: string } } | undefined;
		const detail = errorBody?.error?.message ?? `HTTP ${response.status}`;
		return errorResult(model, `gufo images request failed: ${detail}`);
	}

	const images = parseImages(body);
	if (images.length === 0) {
		return errorResult(model, "gufo returned no images");
	}

	return {
		api: model.api,
		provider: model.provider,
		model: model.id,
		output: images,
		stopReason: "stop",
		timestamp: Date.now(),
	};
}

/**
 * Collect providers from models.json that consist exclusively of image
 * models. Providers mixing chat and image models are skipped on purpose:
 * re-registering them from an extension would replace their chat catalog.
 */
function loadImageProviders(file: string): Array<{ providerId: string; config: ProviderConfig }> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(fs.readFileSync(file, "utf8"));
	} catch {
		return [];
	}
	const providers = (parsed as { providers?: unknown })?.providers;
	if (typeof providers !== "object" || providers === null) return [];

	const result: Array<{ providerId: string; config: ProviderConfig }> = [];
	for (const [providerId, raw] of Object.entries(providers)) {
		if (typeof raw !== "object" || raw === null) continue;
		const config = raw as ProviderConfig;
		const models = config.models;
		if (!Array.isArray(models) || models.length === 0) continue;
		const allImages = models.every(
			(model) =>
				typeof model === "object" &&
				model !== null &&
				model.type === "image" &&
				(model.api === undefined || model.api === IMAGE_API),
		);
		if (allImages) result.push({ providerId, config });
	}
	return result;
}

export default function (pi: ExtensionAPI) {
	const file = path.join(getAgentDir(), "models.json");
	for (const { providerId, config } of loadImageProviders(file)) {
		const models = (config.models ?? []) as ModelDefinition[];
		const images: Record<string, { generateImages: typeof generateImages }> = {};
		for (const model of models) {
			images[model.api ?? IMAGE_API] = { generateImages };
		}
		pi.registerProvider(providerId, {
			...(config.name ? { name: config.name } : {}),
			baseUrl: config.baseUrl ?? DEFAULT_BASE_URL,
			apiKey: config.apiKey ?? "none",
			models: models.map((model) => ({ ...model })),
			images,
		});
	}
}