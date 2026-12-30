"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { eventKey, type EventScope } from "@/lib/events/queries";
import type { Wedding } from "@/lib/events/model";
import { uploadImage } from "@/lib/image-upload";
import { useCurrentForm, useEventContext } from "./query-boundary";

async function command(scope: EventScope, name: string, body: unknown, signal?: AbortSignal) {
  const res = await fetch("/api/bff/images/" + scope.eventId + "/" + name, {
    method: "POST",
    headers: { "content-type": "application/json", "x-wgms-partition": scope.partition },
    body: JSON.stringify(body),
    signal: signal ?? AbortSignal.timeout(15000),
    cache: "no-store",
    redirect: "error",
  });
  if (!res.ok) throw new Error("Image request failed");
  return res;
}
export function Photo({
  id,
  scope,
  alt = "Wedding photo",
}: {
  id: string;
  scope: EventScope;
  alt?: string;
}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    void command(scope, "preview", { id }, controller.signal)
      .then((r) => r.blob())
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setUrl("failed");
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [scope, id]);
  if (!url) return <p role="status">Loading photo…</p>;
  if (url === "failed") return <p>Photo unavailable.</p>;
  return (
    <Image
      src={url}
      alt={alt}
      unoptimized
      width={720}
      height={420}
      style={{ width: "100%", height: "auto", maxHeight: 420, objectFit: "contain" }}
    />
  );
}
type Gallery = { images: { id: string }[]; next: string | null };
export function WeddingImages({ wedding, editable }: { wedding: Wedding; editable: boolean }) {
  const { scope } = useEventContext();
  const current = useCurrentForm();
  const cache = useQueryClient();
  const [pages, setPages] = useState<string[]>([]);
  const after = pages.at(-1);
  const [selected, select] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [message, say] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const gallery = useQuery({
    queryKey: eventKey(scope, "gallery", { after: after ?? "" }),
    queryFn: async ({ signal }): Promise<Gallery> =>
      (await command(scope, "gallery", { after }, signal)).json(),
  });
  const shown = selected ?? wedding.coverFileId;
  async function save(file?: File) {
    if (busy) return;
    setBusy(true);
    say("");
    try {
      if (file) {
        const id = await uploadImage(scope, "EVENT", wedding.id, file, current);
        if (!current()) return;
        select(id);
        setPages([]);
        if (input.current) input.current.value = "";
        say("Photo added. You can set it as the cover.");
      } else {
        await command(scope, "cover", {
          expectedVersion: wedding.version,
          coverImage: selected === wedding.coverFileId ? null : (selected ?? null),
        });
        if (!current()) return;
        select(undefined);
        say(selected && selected !== wedding.coverFileId ? "Cover updated." : "Cover removed.");
      }
    } catch {
      if (current())
        say(
          file
            ? "Upload not confirmed. Check the gallery before retrying."
            : "Cover change not confirmed. Check the refreshed wedding and try again.",
        );
    } finally {
      if (current()) {
        await cache.invalidateQueries({ queryKey: ["weddings", scope.partition, scope.eventId] });
        if (current()) setBusy(false);
      }
    }
  }
  return (
    <section className="wedding-panel wedding-section space-y-4" aria-label="Wedding photos">
      <h2>Wedding photos</h2>
      {gallery.isError ? (
        <p>
          Gallery unavailable. <button onClick={() => void gallery.refetch()}>Retry</button>
        </p>
      ) : gallery.isPending ? (
        <p>Loading gallery…</p>
      ) : (
        <>
          {shown && <Photo key={scope.partition + shown} id={shown} scope={scope} />}
          {!shown && !gallery.data.images.length && <p>No photos yet.</p>}
          <div className="flex flex-wrap gap-3 empty:hidden">
            {wedding.coverFileId && (
              <button disabled={busy} onClick={() => select(undefined)}>
                View cover
              </button>
            )}
            {gallery.data.images.map(({ id }, i) => (
              <button
                key={id}
                disabled={busy}
                aria-pressed={id === shown}
                onClick={() => select(id)}
              >
                Photo {pages.length * 12 + i + 1}
              </button>
            ))}
            {after && (
              <button disabled={busy} onClick={() => setPages(pages.slice(0, -1))}>
                Previous photos
              </button>
            )}
            {gallery.data.next && (
              <button
                disabled={busy}
                onClick={() => gallery.data.next && setPages([...pages, gallery.data.next])}
              >
                More photos
              </button>
            )}
          </div>
          {editable && (
            <fieldset disabled={busy} className="min-w-0 space-y-3">
              {selected && selected !== wedding.coverFileId ? (
                <button onClick={() => void save()}>Set as cover</button>
              ) : (
                wedding.coverFileId && <button onClick={() => void save()}>Remove cover</button>
              )}
              <label className="max-w-lg">
                Add a JPEG, PNG or WebP photo up to 10 MB
                <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" />
              </label>
              <button
                className="wedding-primary"
                onClick={() => {
                  const file = input.current?.files?.[0];
                  if (file) void save(file);
                  else say("Choose a photo first.");
                }}
              >
                Upload photo
              </button>
            </fieldset>
          )}
        </>
      )}
      <p role="status">{busy ? "Saving…" : message}</p>
    </section>
  );
}
