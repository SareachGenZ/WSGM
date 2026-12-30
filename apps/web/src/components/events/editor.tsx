"use client";
import { DateField } from "@/components/date-field";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { fields, localDateTime, toInstant, type Wedding, type Fields } from "@/lib/events/model";
import { useCurrentForm } from "./query-boundary";
import { saveEvent } from "@/lib/events/actions";

export function WeddingEditor({ event, requestKey }: { event?: Wedding; requestKey?: string }) {
  const current = useCurrentForm();
  const [error, setError] = useState("");
  const {
    register,
    setValue,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm<Fields>({
    defaultValues: {
      title: event?.title ?? "",
      coupleNames: event?.coupleNames ?? ["", ""],
      local: event ? localDateTime(event.startsAt, event.timezone) : "",
      timezone: event?.timezone ?? "Asia/Phnom_Penh",
      venue: event?.venue ?? "",
      contact: event?.contact ?? "",
      location: event?.location ?? "",
      description: event?.description ?? "",
    },
  });
  const [zoneSearch, setZoneSearch] = useState<string | null>(null);
  const [activeZone, setActiveZone] = useState(-1);
  const zoneField = register("timezone");
  const matches =
    zoneSearch === null
      ? []
      : Array.from(
          new Set([
            "Asia/Phnom_Penh",
            "Asia/Bangkok",
            "Asia/Singapore",
            "Asia/Ho_Chi_Minh",
            "UTC",
            ...Intl.supportedValuesOf("timeZone"),
          ]),
        )
          .filter((zone) =>
            zone
              .toLowerCase()
              .replaceAll("_", " ")
              .includes(zoneSearch.trim().toLowerCase().replaceAll("_", " ")),
          )
          .slice(0, 8);
  function chooseZone(zone: string) {
    setValue("timezone", zone, { shouldDirty: true });
    setZoneSearch(null);
    setActiveZone(-1);
  }
  const back = event ? "/events/" + event.id : "/events";
  async function submit(values: Fields) {
    setError("");
    const validated = fields.safeParse(values);
    if (!validated.success) {
      setError("Enter the wedding title, names, date and time zone.");
      return;
    }
    if (!toInstant(values.local, values.timezone)) {
      setError("Check the time zone and date. Choose a time that occurs exactly once.");
      return;
    }
    try {
      const result = await saveEvent(
        event
          ? { kind: "edit", id: event.id, version: event.version, values }
          : { kind: "create", key: requestKey, values },
      );
      if (!current()) return;
      if ("error" in result) {
        setError(result.error);
        return;
      }
      window.location.assign("/events/" + result.id);
    } catch {
      setError("Check your connection and retry with the same details.");
    }
  }
  return (
    <>
      <Link href={back}>← {event ? "Wedding details" : "Wedding events"}</Link>
      <h1>{event ? "Edit wedding" : "New wedding"}</h1>
      <form className="wedding-panel wedding-editor" onSubmit={handleSubmit(submit)}>
        <fieldset disabled={isSubmitting}>
          <legend>Wedding details</legend>
          <label className="wide">
            Wedding title
            <input {...register("title")} required placeholder="Wedding celebration" />
          </label>
          {(event?.coupleNames ?? ["", ""]).map((_, i) => (
            <label key={i}>
              Partner {i + 1} name
              <input {...register(`coupleNames.${i}`)} required />
            </label>
          ))}
          <DateField
            label="Local date and time"
            type="datetime-local"
            step="1"
            required
            {...register("local")}
          />
          <div className="zone-field">
            <label htmlFor="wedding-zone">Time zone</label>
            <input
              id="wedding-zone"
              role="combobox"
              autoComplete="off"
              aria-autocomplete="list"
              aria-expanded={matches.length > 0}
              aria-controls="wedding-zones"
              aria-activedescendant={matches[activeZone] ? "zone-" + activeZone : undefined}
              required
              {...zoneField}
              onFocus={() => {
                setZoneSearch("");
                setActiveZone(-1);
              }}
              onClick={() => {
                if (zoneSearch === null) setZoneSearch("");
              }}
              onBlur={(e) => {
                void zoneField.onBlur(e);
                setZoneSearch(null);
                setActiveZone(-1);
              }}
              onChange={(e) => {
                void zoneField.onChange(e);
                setZoneSearch(e.target.value);
                setActiveZone(-1);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setZoneSearch(null);
                  setActiveZone(-1);
                }
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  if (!matches.length) {
                    setZoneSearch("");
                    setActiveZone(0);
                    return;
                  }
                  const index =
                    e.key === "ArrowDown"
                      ? (activeZone + 1) % matches.length
                      : activeZone <= 0
                        ? matches.length - 1
                        : activeZone - 1;
                  setActiveZone(index);
                  document.getElementById("zone-" + index)?.scrollIntoView({ block: "nearest" });
                }
                if (e.key === "Enter" && matches[activeZone]) {
                  e.preventDefault();
                  chooseZone(matches[activeZone]);
                }
              }}
            />
            <ul
              id="wedding-zones"
              className="zone-options"
              role="listbox"
              aria-label="Time zones"
              hidden={!matches.length}
            >
              {matches.map((zone, i) => (
                <li
                  key={zone}
                  role="option"
                  id={"zone-" + i}
                  aria-selected={activeZone === i}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => chooseZone(zone)}
                >
                  {zone.replaceAll("_", " ")}
                </li>
              ))}
            </ul>
          </div>
        </fieldset>
        <fieldset disabled={isSubmitting}>
          <legend>
            Venue and contact <small>Optional</small>
          </legend>
          <label>
            Venue
            <input {...register("venue")} />
          </label>
          <label>
            Location
            <input {...register("location")} />
          </label>
          <label className="wide">
            Contact information
            <input {...register("contact")} />
          </label>
          <label className="wide">
            Description
            <textarea rows={3} {...register("description")} />
          </label>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <div className="wedding-footer">
          <Link href={back}>Cancel</Link>
          <button disabled={isSubmitting} className="wedding-primary">
            {isSubmitting ? "Saving…" : event ? "Save changes" : "Create wedding"}
          </button>
        </div>
      </form>
    </>
  );
}
