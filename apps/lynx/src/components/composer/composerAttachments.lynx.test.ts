import { describe, expect, it } from "@rstest/core";
import { PROVIDER_SEND_TURN_MAX_ATTACHMENTS } from "../../../../../packages/contracts/src/attachmentLimits";

import {
  releasePickedComposerFile,
  resolvePickedComposerFiles,
  stageNativeComposerFiles,
  type NativeComposerFileAttachment,
  type NativeComposerImageAttachment,
} from "./composerAttachments.lynx";
import { useComposerDraftStore } from "../../adapters/composerDraftStore.lynx";
import { retainComposerAttachmentSend } from "./composerAttachmentOwnership.lynx";
import { dispatchComposerTurnAfterStaging } from "./composerDispatch.logic";

const picked = (
  overrides: Partial<{
    token: string;
    name: string;
    mimeType: string;
    sizeBytes: number;
  }> = {},
) => ({
  token: "11111111-1111-4111-8111-111111111111",
  name: "notes.txt",
  mimeType: "text/plain",
  sizeBytes: 12,
  ...overrides,
});

const nativeFile = (token: string, name = "notes.txt"): NativeComposerFileAttachment => ({
  type: "file",
  id: `lynx-file-${token}`,
  token,
  name,
  mimeType: "text/plain",
  sizeBytes: 12,
});

const stagedAttachment = (id: string) => ({
  type: "file" as const,
  id,
  name: `${id}.txt`,
  mimeType: "text/plain",
  sizeBytes: 12,
});

const stagedImageAttachment = (id: string) => ({
  type: "image" as const,
  id,
  name: `${id}.png`,
  mimeType: "image/png",
  sizeBytes: 12,
});

const nativeImage = (token: string, name = "screenshot.png"): NativeComposerImageAttachment => ({
  type: "image",
  id: `lynx-image-${token}`,
  token,
  name,
  mimeType: "image/png",
  sizeBytes: 12,
  previewUrl: "data:image/png;base64,AA==",
});

describe("native composer picked-file intake", () => {
  it("maps a validated host capability into the shared file-card shape", async () => {
    await expect(
      resolvePickedComposerFiles({ existingAttachmentCount: 0, files: [picked()] }),
    ).resolves.toEqual({
      files: [
        {
          type: "file",
          id: "lynx-file-11111111-1111-4111-8111-111111111111",
          token: "11111111-1111-4111-8111-111111111111",
          name: "notes.txt",
          mimeType: "text/plain",
          sizeBytes: 12,
        },
      ],
      images: [],
      rejectedTokens: [],
      error: null,
    });
  });

  it("resolves image previews through the host capability", async () => {
    const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
    async function request<T>(method: string, params: Record<string, unknown>): Promise<T> {
      calls.push({ method, params });
      return { dataUrl: "data:image/png;base64,AA==" } as T;
    }
    const result = await resolvePickedComposerFiles(
      {
        existingAttachmentCount: 0,
        files: [picked({ name: "shot.png", mimeType: "image/png" })],
      },
      request,
    );
    expect(result).toEqual({
      files: [],
      images: [
        {
          type: "image",
          id: "lynx-image-11111111-1111-4111-8111-111111111111",
          token: "11111111-1111-4111-8111-111111111111",
          name: "shot.png",
          mimeType: "image/png",
          sizeBytes: 12,
          previewUrl: "data:image/png;base64,AA==",
        },
      ],
      rejectedTokens: [],
      error: null,
    });
    expect(calls).toEqual([
      {
        method: "attachmentsGetPickedImagePreview",
        params: { token: "11111111-1111-4111-8111-111111111111" },
      },
    ]);
  });

  it("rejects oversized and malformed capabilities without losing valid files", async () => {
    const result = await resolvePickedComposerFiles({
      existingAttachmentCount: 0,
      files: [
        picked(),
        picked({
          token: "22222222-2222-4222-8222-222222222222",
          name: "large.zip",
          sizeBytes: 25 * 1024 * 1024 + 1,
        }),
        picked({ token: "../not-a-capability", name: "bad.txt" }),
      ],
    });

    expect(result.files).toHaveLength(1);
    expect(result.rejectedTokens).toEqual([
      "22222222-2222-4222-8222-222222222222",
      "../not-a-capability",
    ]);
    expect(result.error).toBe("One selected file could not be validated.");
  });

  it("enforces the shared reference limit against existing draft items", async () => {
    const result = await resolvePickedComposerFiles({
      existingAttachmentCount: PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
      files: [picked()],
    });
    expect(result.files).toEqual([]);
    expect(result.rejectedTokens).toEqual(["11111111-1111-4111-8111-111111111111"]);
    expect(result.error).toBe(
      `You can attach up to ${PROVIDER_SEND_TURN_MAX_ATTACHMENTS} references per message.`,
    );
  });

  it("cancels already staged uploads when a later upload fails", async () => {
    const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
    async function request<T>(method: string, params: Record<string, unknown>): Promise<T> {
      calls.push({ method, params });
      if (method === "attachmentsCancel") return { cancelled: true } as T;
      if (params.token === "second-token") throw new Error("read failed");
      return { attachment: stagedAttachment("managed-first") } as T;
    }

    await expect(
      stageNativeComposerFiles(
        {
          threadId: "thread-1",
          files: [nativeFile("first-token"), nativeFile("second-token")],
        },
        request,
      ),
    ).rejects.toThrow("read failed");
    expect(calls).toEqual([
      {
        method: "attachmentsUploadPickedFile",
        params: { token: "first-token", threadId: "thread-1" },
      },
      {
        method: "attachmentsUploadPickedFile",
        params: { token: "second-token", threadId: "thread-1" },
      },
      {
        method: "attachmentsCancel",
        params: { attachmentId: "managed-first" },
      },
    ]);
  });

  it("cancels every staged upload once when dispatch fails", async () => {
    const cancelled: string[] = [];
    let upload = 0;
    async function request<T>(method: string, params: Record<string, unknown>): Promise<T> {
      if (method === "attachmentsCancel") {
        cancelled.push(String(params.attachmentId));
        return { cancelled: true } as T;
      }
      upload += 1;
      return { attachment: stagedAttachment(`managed-${upload}`) } as T;
    }
    const staged = await stageNativeComposerFiles(
      {
        threadId: "thread-1",
        files: [nativeFile("first-token"), nativeFile("second-token")],
      },
      request,
    );

    await expect(
      staged.runWithDispatch(async () => {
        throw new Error("dispatch failed");
      }),
    ).rejects.toThrow("dispatch failed");
    expect(cancelled).toEqual(["managed-1", "managed-2"]);
  });

  it("does not cancel claimed uploads after dispatch succeeds", async () => {
    const cancelled: string[] = [];
    async function request<T>(method: string, params: Record<string, unknown>): Promise<T> {
      if (method === "attachmentsCancel") {
        cancelled.push(String(params.attachmentId));
        return { cancelled: true } as T;
      }
      return { attachment: stagedAttachment("managed-success") } as T;
    }
    const staged = await stageNativeComposerFiles(
      { threadId: "thread-1", files: [nativeFile("first-token")] },
      request,
    );

    await expect(staged.runWithDispatch(async () => "sent")).resolves.toBe("sent");
    expect(cancelled).toEqual([]);
  });

  it("releases and acknowledges an AppSnap only after dispatch succeeds", async () => {
    const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
    async function request<T>(method: string, params: Record<string, unknown>): Promise<T> {
      calls.push({ method, params });
      if (method === "attachmentsUploadPickedFile") {
        return { attachment: stagedImageAttachment("managed-appsnap") } as T;
      }
      return { ok: true } as T;
    }
    const image = {
      ...nativeImage("appsnap-token"),
      appSnapCaptureId: "capture-1",
    };
    const staged = await stageNativeComposerFiles(
      { threadId: "thread-1", files: [image] },
      request,
    );

    await expect(staged.runWithDispatch(async () => "sent")).resolves.toBe("sent");
    expect(calls.slice(1)).toEqual([
      {
        method: "attachmentsReleasePickedFile",
        params: { token: "appsnap-token" },
      },
      {
        method: "appSnapAcknowledgeCapture",
        params: { captureId: "capture-1" },
      },
    ]);
  });

  it("retains the AppSnap capability and capture when dispatch fails", async () => {
    const methods: string[] = [];
    async function request<T>(method: string, _params: Record<string, unknown>): Promise<T> {
      methods.push(method);
      if (method === "attachmentsUploadPickedFile") {
        return { attachment: stagedImageAttachment("managed-appsnap") } as T;
      }
      return { cancelled: true } as T;
    }
    const staged = await stageNativeComposerFiles(
      {
        threadId: "thread-1",
        files: [
          {
            ...nativeImage("appsnap-token"),
            appSnapCaptureId: "capture-1",
          },
        ],
      },
      request,
    );

    await expect(
      staged.runWithDispatch(async () => {
        throw new Error("dispatch failed");
      }),
    ).rejects.toThrow("dispatch failed");
    expect(methods).toEqual(["attachmentsUploadPickedFile", "attachmentsCancel"]);
  });

  it("uploads image and file capabilities with matching server types", async () => {
    const uploaded: string[] = [];
    async function request<T>(method: string, params: Record<string, unknown>): Promise<T> {
      if (method !== "attachmentsUploadPickedFile") {
        return { cancelled: true } as T;
      }
      uploaded.push(String(params.token));
      const isImage = params.token === "image-token";
      return {
        attachment: isImage
          ? {
              type: "image",
              id: "managed-image",
              name: "screenshot.png",
              mimeType: "image/png",
              sizeBytes: 12,
            }
          : stagedAttachment("managed-file"),
      } as T;
    }
    const staged = await stageNativeComposerFiles(
      {
        threadId: "thread-1",
        files: [nativeImage("image-token"), nativeFile("file-token")],
      },
      request,
    );

    expect(uploaded).toEqual(["image-token", "file-token"]);
    expect(staged.attachments.map((attachment) => attachment.type)).toEqual(["image", "file"]);
  });

  // Upstream's order on a send that hands the thread to another provider: stage, hand off,
  // dispatch. The handoff abandons the source provider's session, so nothing that can still
  // fail on this side may come after it except the dispatch itself.
  describe("a send that hands the thread off", () => {
    const uploads = (failingToken?: string) => {
      const calls: string[] = [];
      let upload = 0;
      async function request<T>(method: string, params: Record<string, unknown>): Promise<T> {
        if (method === "attachmentsCancel") {
          calls.push(`cancel:${String(params.attachmentId)}`);
          return { cancelled: true } as T;
        }
        if (params.token === failingToken) {
          calls.push("upload-failed");
          throw new Error("picked file expired");
        }
        upload += 1;
        calls.push(`upload:managed-${upload}`);
        return { attachment: stagedAttachment(`managed-${upload}`) } as T;
      }
      return { calls, request };
    };
    const stage = (request: ReturnType<typeof uploads>["request"], tokens: string[]) => () =>
      stageNativeComposerFiles(
        { threadId: "thread-1", files: tokens.map((t) => nativeFile(t)) },
        request,
      );

    it("leaves the thread on its provider when an attachment cannot be staged", async () => {
      const { calls, request } = uploads("expired-token");
      await expect(
        dispatchComposerTurnAfterStaging({
          stage: stage(request, ["first-token", "expired-token"]),
          handOff: async () => {
            calls.push("handoff");
          },
          dispatch: async () => {
            calls.push("dispatch");
          },
        }),
      ).rejects.toThrow("picked file expired");
      // No handoff was requested, so the source session was never abandoned.
      expect(calls).toEqual(["upload:managed-1", "upload-failed", "cancel:managed-1"]);
    });

    it("hands off only after every attachment is staged, then dispatches with them", async () => {
      const { calls, request } = uploads();
      await dispatchComposerTurnAfterStaging({
        stage: stage(request, ["first-token", "second-token"]),
        handOff: async () => {
          calls.push("handoff");
        },
        dispatch: async (attachments) => {
          calls.push(`dispatch:${attachments.map((attachment) => attachment.id).join(",")}`);
        },
      });
      expect(calls).toEqual([
        "upload:managed-1",
        "upload:managed-2",
        "handoff",
        "dispatch:managed-1,managed-2",
      ]);
    });

    it("cancels the staged uploads when the handoff fails, and never dispatches", async () => {
      const { calls, request } = uploads();
      await expect(
        dispatchComposerTurnAfterStaging({
          stage: stage(request, ["first-token"]),
          handOff: async () => {
            throw new Error("Claude could not start: signed out");
          },
          dispatch: async () => {
            calls.push("dispatch");
          },
        }),
      ).rejects.toThrow("Claude could not start: signed out");
      expect(calls).toEqual(["upload:managed-1", "cancel:managed-1"]);
    });
  });
});

describe("handoff attachment capability ownership", () => {
  it("retains copied capabilities through removal, concurrent sends and failed-send restoration", async () => {
    const token = "handoff-shared-token";
    const released: string[] = [];
    async function request<T>(_method: string, params: Record<string, unknown>): Promise<T> {
      released.push(String(params.token));
      return { ok: true } as T;
    }
    useComposerDraftStore.setState({ draftsByThreadId: {} });
    const store = useComposerDraftStore.getState();
    store.addFiles("source", [nativeFile(token)]);
    store.copyTransferableComposerState("source", "target");
    store.removeFile("source", `lynx-file-${token}`);
    await releasePickedComposerFile(token, request);
    expect(released).toEqual([]);
    const first = store.takeDraftContent("target");
    const releaseFirst = retainComposerAttachmentSend([token, token]);
    const releaseSecond = retainComposerAttachmentSend([token]);
    await releasePickedComposerFile(token, request);
    releaseFirst();
    releaseFirst();
    await releasePickedComposerFile(token, request);
    expect(released).toEqual([]);
    store.restoreDraftContent("target", first!);
    releaseSecond();
    await releasePickedComposerFile(token, request);
    expect(released).toEqual([]);
    store.removeFile("target", `lynx-file-${token}`);
    await releasePickedComposerFile(token, request);
    expect(released).toEqual([token]);
  });
});
