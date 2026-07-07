import { describe, expect, it, vi } from "vitest";
import { HERMES_SESSION_HEADER } from "./user";
import { uploadHermesAttachment } from "./attachment-upload";

describe("uploadHermesAttachment", () => {
  it("posts the file to the Hermes attachment endpoint", async () => {
    const file = new File(["hello"], "notes.txt", { type: "text/plain" });
    const fetchImpl = vi.fn(async () =>
      Response.json({
        type: "data",
        value: "aGVsbG8=",
        mimeType: "text/plain",
        metadata: { attachmentId: "att-1" },
      }),
    );

    const result = await uploadHermesAttachment(file, {
      fetch: fetchImpl,
      sessionId: "session-1",
    });

    expect(result).toMatchObject({
      type: "data",
      value: "aGVsbG8=",
      mimeType: "text/plain",
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      "/api/hermes/attachments",
      expect.objectContaining({
        method: "POST",
        headers: { [HERMES_SESSION_HEADER]: "session-1" },
        body: expect.any(FormData),
      }),
    );
  });

  it("throws the server error message when upload fails", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ message: "Unsupported file type" }, { status: 415 }),
    );

    await expect(
      uploadHermesAttachment(new File(["{}"], "data.json"), {
        fetch: fetchImpl,
        sessionId: "session-1",
      }),
    ).rejects.toThrow("Unsupported file type");
  });
});
