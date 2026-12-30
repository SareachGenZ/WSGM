"use client";

import { useId, useRef, useState, type ComponentPropsWithRef, type KeyboardEvent } from "react";

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) =>
  [String(d.getFullYear()).padStart(4, "0"), pad(d.getMonth() + 1), pad(d.getDate())].join("-");
const monthNames = Array.from({ length: 12 }, (_, i) =>
  new Date(2020, i, 1).toLocaleString("en", { month: "long" }),
);
const clockOptions = (count: number, start = 0) =>
  Array.from({ length: count }, (_, i) => (
    <option key={i} value={i + start}>
      {pad(i + start)}
    </option>
  ));
type Props = Omit<ComponentPropsWithRef<"input">, "type" | "value"> & {
  label: string;
  type: "date" | "datetime-local";
};

export function DateField({ label, type, step, ...props }: Props) {
  const id = useId();
  const field = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState("");
  const [cursor, setCursor] = useState<Date | null>(null);
  const [clock, setClock] = useState({ hour: 0, minute: 0, second: 0 });
  const timed = type === "datetime-local";
  const seconds = Number(step) === 1;
  function open() {
    const input = field.current?.querySelector("input");
    if (!input || input.matches(":disabled") || dialog.current?.open) return;
    const [date, time] = input.value.split("T");
    const now = new Date();
    const [hour = now.getHours(), minute = now.getMinutes(), second = 0] = time
      ? time.split(":").map(Number)
      : [];
    const day = date ? new Date(date + "T12:00") : now;
    setSelected(dayKey(day));
    setCursor(day);
    setClock({ hour, minute, second });
    dialog.current?.showModal();
  }
  function commit(value: string) {
    const input = field.current?.querySelector("input");
    if (!input) return;
    // Keep the native field as the form's source of truth, including validation and reset.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    dialog.current?.close();
  }
  function apply() {
    const time =
      pad(clock.hour) + ":" + pad(clock.minute) + (seconds ? ":" + pad(clock.second) : "");
    commit(timed ? selected + "T" + time : selected);
  }
  const year = cursor?.getFullYear() ?? 2000;
  const month = cursor?.getMonth() ?? 0;
  const count = new Date(year, month + 1, 0).getDate();
  const offset = new Date(year, month, 1).getDay();
  function moveMonth(target: number, targetYear = year) {
    const next = new Date(targetYear, target, 1, 12);
    if (next.getFullYear() < 100 || next.getFullYear() > 9999) return;
    next.setDate(Math.min(cursor?.getDate() ?? 1, new Date(targetYear, target + 1, 0).getDate()));
    setCursor(next);
    setSelected(dayKey(next));
  }
  function moveDay(e: KeyboardEvent<HTMLButtonElement>) {
    const delta: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    const offsetDays = delta[e.key];
    if (!cursor || !offsetDays) return;
    e.preventDefault();
    const next = new Date(year, month, cursor.getDate() + offsetDays, 12);
    if (next.getFullYear() < 100 || next.getFullYear() > 9999) return;
    setCursor(next);
    setSelected(dayKey(next));
    requestAnimationFrame(() =>
      dialog.current?.querySelector<HTMLButtonElement>("[aria-pressed=true]")?.focus(),
    );
  }
  return (
    <div className="date-field" ref={field}>
      <label htmlFor={id}>{label}</label>
      <div className="date-control">
        <input
          {...props}
          id={id}
          type={type}
          step={step}
          onClick={(e) => {
            e.preventDefault();
            open();
          }}
          onKeyDown={(e) => {
            if (e.key === "F4" || e.key === " " || (e.key === "ArrowDown" && e.altKey)) {
              e.preventDefault();
              open();
            }
          }}
        />
        <button type="button" aria-label={"Choose " + label} aria-haspopup="dialog" onClick={open}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            aria-hidden="true"
          >
            <rect x="3" y="5" width="18" height="16" rx="3" />
            <path d="M7 3v5m10-5v5M3 11h18M7 15h2m3 0h2" />
          </svg>
        </button>
      </div>
      <dialog
        ref={dialog}
        className="calendar"
        aria-label={label}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div className="calendar-body">
          <div className="calendar-row">
            <strong>{label}</strong>
            <button
              type="button"
              aria-label="Close calendar"
              onClick={() => dialog.current?.close()}
            >
              &times;
            </button>
          </div>
          {cursor && (
            <>
              <div className="calendar-row">
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => moveMonth(month - 1)}
                >
                  &lsaquo;
                </button>
                <select
                  aria-label="Month"
                  value={month}
                  onChange={(e) => moveMonth(+e.target.value)}
                >
                  {monthNames.map((name, i) => (
                    <option key={name} value={i}>
                      {name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Year"
                  value={year}
                  onChange={(e) => moveMonth(month, +e.target.value)}
                >
                  {Array.from({ length: 201 }, (_, i) => year - 100 + i)
                    .filter((y) => y >= 100 && y <= 9999)
                    .map((y) => (
                      <option key={y}>{y}</option>
                    ))}
                </select>
                <button type="button" aria-label="Next month" onClick={() => moveMonth(month + 1)}>
                  &rsaquo;
                </button>
              </div>
              <div className="calendar-days">
                {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
                  <span key={d}>{d}</span>
                ))}
                {Array.from({ length: count }, (_, i) => {
                  const date = new Date(year, month, i + 1, 12);
                  const key = dayKey(date);
                  return (
                    <button
                      key={i}
                      type="button"
                      aria-label={date.toLocaleDateString("en", { dateStyle: "full" })}
                      aria-current={key === dayKey(new Date()) ? "date" : undefined}
                      aria-pressed={key === selected}
                      tabIndex={key === selected ? 0 : -1}
                      style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
                      onKeyDown={moveDay}
                      onClick={() => {
                        setCursor(date);
                        setSelected(key);
                      }}
                    >
                      {i + 1}
                    </button>
                  );
                })}
              </div>
              {timed && (
                <div className="calendar-clock">
                  <select
                    aria-label="Hour"
                    value={clock.hour % 12 || 12}
                    onChange={(e) =>
                      setClock({
                        ...clock,
                        hour: (+e.target.value % 12) + (clock.hour >= 12 ? 12 : 0),
                      })
                    }
                  >
                    {clockOptions(12, 1)}
                  </select>
                  <select
                    aria-label="Minute"
                    value={clock.minute}
                    onChange={(e) => setClock({ ...clock, minute: +e.target.value })}
                  >
                    {clockOptions(60)}
                  </select>
                  {seconds && (
                    <select
                      aria-label="Second"
                      value={clock.second}
                      onChange={(e) => setClock({ ...clock, second: +e.target.value })}
                    >
                      {clockOptions(60)}
                    </select>
                  )}
                  <select
                    aria-label="AM or PM"
                    value={clock.hour >= 12 ? "PM" : "AM"}
                    onChange={(e) =>
                      setClock({
                        ...clock,
                        hour: (clock.hour % 12) + (e.target.value === "PM" ? 12 : 0),
                      })
                    }
                  >
                    <option>AM</option>
                    <option>PM</option>
                  </select>
                </div>
              )}
              <div className="calendar-row calendar-footer">
                <button type="button" onClick={() => commit("")}>
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const today = new Date();
                    setCursor(today);
                    setSelected(dayKey(today));
                  }}
                >
                  Today
                </button>
                <button type="button" className="calendar-apply" onClick={apply}>
                  Apply
                </button>
              </div>
            </>
          )}
        </div>
      </dialog>
    </div>
  );
}
