/**
 * Gufo Speech — Qwen3 TTS/ASR tools for pi.
 *
 * Unlike images, Pi has no built-in "speech" provider type, so this
 * extension registers plain custom tools that talk to the gufo servers
 * started from gufo.run:
 *
 *   gufo serve tts --port 9933  (Qwen3-TTS-12Hz-1.7B-Base, OpenAI /v1/audio/speech)
 *   gufo serve asr --port 9934  (Qwen3-ASR 1.7B,         OpenAI /v1/audio/transcriptions)
 *
 * Tools:
 *   gufo_say    text -> speech, saved as WAV under /ai/models/tmp/speech/
 *   gufo_listen audio file -> transcript text
 *
 * Configuration via environment variables (defaults match gufo.run):
 *   GUFO_TTS_URL   (default http://localhost:9933/v1)
 *   GUFO_ASR_URL   (default http://localhost:9934/v1)
 *   GUFO_TTS_MODEL (default qwen3-tts-12hz-1.7b-base)
 *   GUFO_ASR_MODEL (default qwen3-asr-1.7b)
 *   GUFO_SPEECH_DIR (default /ai/models/tmp/speech) — where WAVs are written
 *
 * The TTS checkpoint is the Base variant: voices are clones registered on
 * the server (gufo_qwen3_tts -- --voice name=ref.wav) or passed per request
 * as reference audio. List them with GET /v1/audio/voices.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

const TTS_URL = process.env.GUFO_TTS_URL ?? "http://localhost:9933/v1";
const ASR_URL = process.env.GUFO_ASR_URL ?? "http://localhost:9934/v1";
const TTS_MODEL = process.env.GUFO_TTS_MODEL ?? "qwen3-tts-12hz-1.7b-base";
const ASR_MODEL = process.env.GUFO_ASR_MODEL ?? "qwen3-asr-1.7b";
const SPEECH_DIR = process.env.GUFO_SPEECH_DIR ?? "/ai/models/tmp/speech";

const SAY_PARAMS = Type.Object({
	text: Type.String({ description: "Text to synthesize into speech" }),
	voice: Type.Optional(
		Type.String({
			description:
				"Voice name registered on the TTS server (see GET /v1/audio/voices). Omit to use the server default.",
		}),
	),
	outFile: Type.Optional(
		Type.String({ description: "Output WAV path. Default: <speech dir>/speech-<timestamp>.wav" }),
	),
});

const LISTEN_PARAMS = Type.Object({
	audioPath: Type.String({
		description:
			"Path to an audio file (WAV, FLAC, MP3, Ogg, WebM, M4A/MP4, raw AAC; up to 30 minutes)",
	}),
	language: Type.Optional(
		Type.String({ description: "Optional language hint, e.g. 'ru' or 'en'" }),
	),
	prompt: Type.Optional(
		Type.String({ description: "Optional context/prompt to bias transcription" }),
	),
});

async function readError(response: Response): Promise<string> {
	let detail = `HTTP ${response.status}`;
	try {
		const body = (await response.json()) as { error?: { message?: string } };
		if (body?.error?.message) detail = body.error.message;
	} catch {
		// non-JSON error body; keep the status line
	}
	return detail;
}

export default function gufoSpeech(pi: ExtensionAPI) {
	pi.registerTool({
		name: "gufo_say",
		label: "Gufo Say (TTS)",
		description:
			"Synthesize speech from text with the local gufo Qwen3-TTS server and save a WAV file. Returns the WAV path. Requires the TTS server (gufo_qwen3_tts from gufo.run, port 9933).",
		promptSnippet: "Turn text into a speech WAV file via the local gufo TTS server",
		promptGuidelines: [
			"Use gufo_say when the user asks to speak, voice, or narrate text aloud as an audio file.",
		],
		parameters: SAY_PARAMS,
		async execute(_toolCallId, params, signal) {
			const base = TTS_URL.replace(/\/+$/, "");
			let response: Response;
			try {
				response = await fetch(`${base}/audio/speech`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						model: TTS_MODEL,
						...(params.voice ? { voice: params.voice } : {}),
						input: params.text,
					}),
					signal,
				});
			} catch (error) {
				const detail = error instanceof Error ? error.message : String(error);
				throw new Error(`gufo TTS request failed (is gufo_qwen3_tts running?): ${detail}`);
			}

			if (!response.ok) {
				throw new Error(`gufo TTS request failed: ${await readError(response)}`);
			}

			const bytes = new Uint8Array(await response.arrayBuffer());
			const outPath =
				params.outFile ??
				path.join(SPEECH_DIR, `speech-${new Date().toISOString().replace(/[:.]/g, "-")}.wav`);
			fs.mkdirSync(path.dirname(outPath), { recursive: true });
			fs.writeFileSync(outPath, bytes);

			return {
				content: [
					{ type: "text", text: `Speech saved to ${outPath} (${bytes.length} bytes)` },
				],
				details: { path: outPath, bytes: bytes.length },
			};
		},
	});

	pi.registerTool({
		name: "gufo_listen",
		label: "Gufo Listen (ASR)",
		description:
			"Transcribe an audio file with the local gufo Qwen3-ASR server. Returns the transcript text. Requires the ASR server (gufo_qwen3_asr from gufo.run, port 9934).",
		promptSnippet: "Transcribe an audio file via the local gufo ASR server",
		promptGuidelines: [
			"Use gufo_listen when the user provides an audio file and wants its transcript or contents.",
		],
		parameters: LISTEN_PARAMS,
		async execute(_toolCallId, params, signal) {
			const audioPath = path.resolve(params.audioPath);
			if (!fs.existsSync(audioPath)) {
				throw new Error(`Audio file not found: ${audioPath}`);
			}

			const base = ASR_URL.replace(/\/+$/, "");
			const form = new FormData();
			form.set("model", ASR_MODEL);
			form.set("response_format", "json");
			if (params.language) form.set("language", params.language);
			if (params.prompt) form.set("prompt", params.prompt);
			form.set(
				"file",
				new Blob([await fs.promises.readFile(audioPath)], { type: "application/octet-stream" }),
				path.basename(audioPath),
			);

			let response: Response;
			try {
				response = await fetch(`${base}/audio/transcriptions`, {
					method: "POST",
					body: form,
					signal,
				});
			} catch (error) {
				const detail = error instanceof Error ? error.message : String(error);
				throw new Error(`gufo ASR request failed (is gufo_qwen3_asr running?): ${detail}`);
			}

			if (!response.ok) {
				throw new Error(`gufo ASR request failed: ${await readError(response)}`);
			}

			const body = (await response.json()) as { text?: string };
			const text = body.text ?? "";
			return {
				content: [{ type: "text", text: text || "(empty transcript)" }],
				details: { path: audioPath, text },
			};
		},
	});
}