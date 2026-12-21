import type { EventScope } from "./events/queries";

class UploadError extends Error {
  constructor(readonly status: number) {
    super("Image unavailable");
  }
}

export async function uploadImage(
  scope: EventScope,
  ownerType: "EVENT" | "GIFT",
  ownerId: string,
  file: File,
  current: () => boolean = () => true,
) {
  if (
    !scope.eventId ||
    (ownerType === "EVENT" && ownerId !== scope.eventId) ||
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    !file.size ||
    file.size > 10485760
  )
    throw new Error("Choose a JPEG, PNG or WebP image up to 10 MB.");
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  const checksum = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  async function post(command: string, body: unknown, key: string) {
    if (!current()) throw new UploadError(410);
    const res = await fetch("/api/bff/images/" + scope.eventId + "/" + command, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: {
        "content-type": "application/json",
        "x-wgms-partition": scope.partition,
        "idempotency-key": key,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new UploadError(res.status);
    return (await res.json()).data;
  }
  const { fileId, uploadUrl } = await post(
    "upload-intents",
    { ownerId, ownerType, mimeType: file.type, sizeBytes: file.size, checksum },
    crypto.randomUUID(),
  );
  const url = new URL(uploadUrl);
  if (
    url.origin !== "https://storage.googleapis.com" ||
    !/^[a-f0-9-]{36}$/i.test(fileId) ||
    !url.pathname.endsWith("/uploads/" + fileId)
  )
    throw new Error("Invalid upload destination");
  if (!current()) throw new UploadError(410);
  const put = await fetch(url, {
    method: "PUT",
    body: file,
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(60000),
    headers: { "Content-Type": file.type, "x-goog-if-generation-match": "0" },
  });
  if (!put.ok) throw new Error("Upload failed");
  const key = crypto.randomUUID();
  // A pending scan returns 409. Poll only completion, never repeat the PUT.
  let retriedLoss = false;
  for (let attempt = 0; attempt < 7; attempt++) {
    try {
      const receipt = await post(fileId, {}, key);
      if (receipt?.fileId !== fileId || receipt.status !== "READY") throw new UploadError(422);
      return fileId as string;
    } catch (error) {
      if (error instanceof UploadError && error.status === 409) {
        if (attempt === 6) throw error;
        await new Promise((resolve) => setTimeout(resolve, Math.min(4000, 500 * 2 ** attempt)));
      } else {
        if (retriedLoss || (error instanceof UploadError && error.status !== 503)) throw error;
        retriedLoss = true;
      }
    }
  }
  throw new Error("Image unavailable");
}
