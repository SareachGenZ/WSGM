"use client";
import { useState, type FormEvent } from "react";
import { saveEvent } from "@/lib/events/actions";
import { useCurrentForm } from "./query-boundary";

export function WeddingCurrencies({
  id,
  version,
  currencies,
  locked,
}: {
  id: string;
  version: number;
  currencies: ("KHR" | "USD")[];
  locked: boolean;
}) {
  const current = useCurrentForm();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || busy) return;
    const allowedCurrencies = new FormData(event.currentTarget).getAll("currency");
    if (!allowedCurrencies.length) {
      setMessage("Choose at least one currency.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = await saveEvent({ kind: "currencies", id, version, allowedCurrencies });
      if (!current()) return;
      if ("error" in result) setMessage(result.error);
      else window.location.reload();
    } catch {
      setMessage("Reload the wedding to check whether your changes were saved.");
    } finally {
      if (current()) setBusy(false);
    }
  }
  return (
    <section className="wedding-panel wedding-section">
      <h2>Gift currencies</h2>
      <p>
        Choose which currencies collectors can use for new gifts. Existing amounts stay unchanged.
      </p>
      {locked ? (
        <p>{currencies.join(", ")}</p>
      ) : (
        <form onSubmit={submit} aria-label="Gift currencies">
          <fieldset
            disabled={busy}
            className="mt-4 flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2"
          >
            <legend className="sr-only">Allowed currencies</legend>
            {(["KHR", "USD"] as const).map((code) => (
              <label key={code}>
                <input
                  type="checkbox"
                  name="currency"
                  value={code}
                  defaultChecked={currencies.includes(code)}
                />
                {code === "KHR" ? "Cambodian riel (KHR)" : "US dollar (USD)"}
              </label>
            ))}
            <button type="submit" className="wedding-primary">
              {busy ? "Saving…" : "Save currencies"}
            </button>
          </fieldset>
          {message && <p role="alert">{message}</p>}
        </form>
      )}
    </section>
  );
}
