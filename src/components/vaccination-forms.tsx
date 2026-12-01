"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { APPOINTMENT_DAILY_CAPACITY, APPOINTMENT_SLOT_CAPACITY, getAppointmentSlotEnd } from "@/lib/vaccination-schedule";

type Session = {
  session_id: string;
  session_date: string;
  starts_at: string;
  ends_at: string;
  remaining_capacity: number;
};

type CalendarDay = {
  session_date: string;
  total_capacity: number;
  booked_count: number;
  available_slots: number;
  session_status: "open" | "full" | "cancelled" | "holiday" | "closed";
  holiday_name: string | null;
};

type CalendarSlot = {
  session_id: string;
  session_date: string;
  session_time: string;
  ends_at: string;
  total_capacity: number;
  booked_count: number;
  available_slots: number;
  session_status: "open" | "full" | "cancelled" | "holiday" | "closed";
};

function formatSession(session: Session): string {
  const date = new Date(`${session.session_date}T00:00:00+05:30`);
  const dateText = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "full",
    timeZone: "Asia/Kolkata",
  }).format(date);
  return `${dateText} · ${formatTime(session.starts_at)}–${formatTime(session.ends_at)} · ${session.remaining_capacity} slots`;
}

function getIndiaDate(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function getIndiaMonth(): string {
  return getIndiaDate().slice(0, 7);
}

function getIndiaTime(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("hour")}:${part("minute")}`;
}

function formatTime(value: string): string {
  const [hours, minutes] = value.slice(0, 5).split(":").map(Number);
  const hour = hours % 12 || 12;
  return `${hour}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

function formatMonth(month: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}

function moveMonth(month: string, offset: number): string {
  const [year, value] = month.split("-").map(Number);
  return new Date(Date.UTC(year, value - 1 + offset, 1)).toISOString().slice(0, 7);
}

function getMonthEnd(month: string): string {
  const [year, value] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, value, 0)).getUTCDate();
  return `${month}-${String(lastDay).padStart(2, "0")}`;
}

export function BookingForm({ configured }: { configured: boolean }) {
  const [month, setMonth] = useState(getIndiaMonth);
  const [today, setToday] = useState(getIndiaDate);
  const [currentTime, setCurrentTime] = useState(getIndiaTime);
  const todayRef = useRef(today);
  const monthRef = useRef(month);
  const [calendarDays, setCalendarDays] = useState<CalendarDay[]>([]);
  const [calendarSlots, setCalendarSlots] = useState<CalendarSlot[]>([]);
  const [selectedDate, setSelectedDate] = useState("");
  const [selectedSlotId, setSelectedSlotId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadingCalendar, setLoadingCalendar] = useState(true);
  const [bookingEnabled, setBookingEnabled] = useState(configured);
  const [confirmation, setConfirmation] = useState<{
    registrationNumber: string;
    appointmentDate: string;
    sessionTime: string;
  } | null>(null);

  useEffect(() => {
    monthRef.current = month;
  }, [month]);

  useEffect(() => {
    const refreshToday = () => {
      const nextToday = getIndiaDate();
      setCurrentTime(getIndiaTime());
      const previousToday = todayRef.current;
      todayRef.current = nextToday;
      setToday(nextToday);

      const nextMonth = nextToday.slice(0, 7);
      if (nextMonth !== previousToday.slice(0, 7) && monthRef.current === previousToday.slice(0, 7)) {
        monthRef.current = nextMonth;
        setMonth(nextMonth);
      }
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") refreshToday();
    };
    const interval = window.setInterval(refreshToday, 30_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, []);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    const refreshAvailability = async (showLoading: boolean) => {
      if (inFlight) return;
      inFlight = true;
      if (showLoading) setLoadingCalendar(true);
      try {
        const response = await fetch(`/api/vaccination/sessions?from=${month}-01&to=${getMonthEnd(month)}`);
        const data = await response.json() as {
          days?: CalendarDay[];
          slots?: CalendarSlot[];
          bookingEnabled?: boolean;
          error?: string;
        };
        if (!response.ok) throw new Error(data.error ?? "Appointment availability is unavailable.");
        if (active) {
          setCalendarDays(data.days ?? []);
          setCalendarSlots(data.slots ?? []);
          setBookingEnabled(data.bookingEnabled === true);
        }
      } catch (reason) {
        if (active) setMessage(reason instanceof Error ? reason.message : "Could not load appointment dates.");
      } finally {
        if (active) setLoadingCalendar(false);
        inFlight = false;
      }
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refreshAvailability(false);
    };
    void refreshAvailability(true);
    const interval = window.setInterval(refreshWhenVisible, 60_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [month]);

  function changeMonth(offset: number) {
    setLoadingCalendar(true);
    setSelectedDate("");
    setSelectedSlotId("");
    const nextMonth = moveMonth(month, offset);
    monthRef.current = nextMonth;
    setMonth(nextMonth);
  }

  const [year, monthNumber] = month.split("-").map(Number);
  const firstDay = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const leadingBlanks = (firstDay + 6) % 7;
  const dayMap = new Map(calendarDays.map((day) => [day.session_date, day]));
  const calendarCells: Array<{ date: string; day: CalendarDay | null } | null> = [
    ...Array.from({ length: leadingBlanks }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => {
      const date = `${month}-${String(index + 1).padStart(2, "0")}`;
      return { date, day: dayMap.get(date) ?? null };
    }),
  ];
  while (calendarCells.length % 7 !== 0) calendarCells.push(null);

  const selectedDay = calendarDays.find((day) => day.session_date === selectedDate);
  const selectedDateSlots = calendarSlots.filter((slot) => slot.session_date === selectedDate);
  const selectedSlot = selectedDateSlots.find((slot) => slot.session_id === selectedSlotId);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(false);
    setMessage("");
    setConfirmation(null);
    const form = event.currentTarget;
    try {
      const response = await fetch("/api/vaccination/book", {
        method: "POST",
        body: new FormData(form),
      });
      const result = await response.json() as {
        error?: string;
        message?: string;
        bookingReference?: string;
        registrationNumber?: string;
        appointmentDate?: string;
        sessionTime?: string;
      };
      if (!response.ok) throw new Error(result.error ?? "We could not submit your registration.");
      setConfirmation({
        registrationNumber: result.registrationNumber ?? result.bookingReference ?? "",
        appointmentDate: result.appointmentDate ?? selectedDate,
        sessionTime: result.sessionTime ?? selectedSlot?.session_time ?? "10:00",
      });
      setMessage(result.message ?? "Your appointment is confirmed.");
      form.reset();
      setSelectedDate("");
      setSelectedSlotId("");
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : "We could not submit the form.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="portal-form" onSubmit={submit}>
      {!configured && (
        <div className="portal-warning" role="status">
          The secure booking service is not connected yet. Registration remains
          disabled until the hospital configures its Supabase project, confirms
          appointment policies and publishes available sessions.
        </div>
      )}
      {configured && !bookingEnabled && (
        <div className="portal-warning" role="status">
          The hospital has not opened online booking. Calendar dates are shown for planning only.
        </div>
      )}
      <div className="form-grid">
        <div className="field">
          <label htmlFor="fullName">Full name as shown on passport *</label>
          <input id="fullName" name="fullName" autoComplete="name" required maxLength={120} />
        </div>
        <div className="field">
          <label htmlFor="passportNumber">Passport number *</label>
          <input id="passportNumber" name="passportNumber" autoComplete="off" required maxLength={32} />
          <span className="field-hint">Used only to prevent duplicate active bookings; the number itself is not retained.</span>
        </div>
        <div className="field">
          <label htmlFor="aadhaarNumber">Aadhaar card number *</label>
          <input id="aadhaarNumber" name="aadhaarNumber" inputMode="numeric" autoComplete="off" required minLength={12} maxLength={12} pattern="[2-9][0-9]{11}" />
          <span className="field-hint">Your Aadhaar number is encrypted before it is stored.</span>
        </div>
        <div className="field">
          <label htmlFor="email">Email address</label>
          <input id="email" name="email" type="email" autoComplete="email" maxLength={254} />
        </div>
        <div className="field">
          <label htmlFor="phone">Phone number *</label>
          <input id="phone" name="phone" type="tel" autoComplete="tel" required minLength={7} maxLength={24} />
        </div>
      </div>

      <fieldset className="field">
        <legend className="field-label">Select an appointment date *</legend>
        <div className="calendar-toolbar">
          <button className="button button-outline" type="button" onClick={() => changeMonth(-1)} disabled={month <= getIndiaMonth()}>Previous month</button>
          <strong aria-live="polite">{formatMonth(month)}</strong>
          <button className="button button-outline" type="button" onClick={() => changeMonth(1)}>Next month</button>
        </div>
        <div className="appointment-calendar" aria-busy={loadingCalendar}>
          <div className="calendar-weekdays" aria-hidden="true">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((weekday) => <span key={weekday}>{weekday}</span>)}
          </div>
          <div className="calendar-days">
            {calendarCells.map((cell, index) => {
              if (!cell) return <span className="calendar-empty" key={`empty-${index}`} aria-hidden="true" />;
              const { date, day } = cell;
              const status = day?.session_status ?? "unavailable";
              const isPast = date < today;
              const available = !isPast && status === "open" && Boolean(day && day.available_slots > 0);
              const isSelected = selectedDate === date;
              const label = day?.holiday_name
                ? `${date}: ${day.holiday_name}`
                : `${date}: ${status === "open" ? `${day?.available_slots} slots available` : status}`;
              return (
                <button
                  className={`calendar-day calendar-day-${status}${isSelected ? " calendar-day-selected" : ""}`}
                  type="button"
                  key={date}
                  disabled={!available || loadingCalendar}
                  aria-label={label}
                  aria-pressed={isSelected}
                  title={day?.holiday_name ?? label}
                  onClick={() => { setSelectedDate(date); setSelectedSlotId(""); setMessage(""); setConfirmation(null); }}
                >
                  <span>{Number(date.slice(-2))}</span>
                  {status === "holiday" && <small>{day?.holiday_name}</small>}
                  {status === "full" && <small>Full</small>}
                  {status === "open" && day && <small>{day.available_slots} slots</small>}
                </button>
              );
            })}
          </div>
        </div>
        <div className="calendar-legend" aria-label="Calendar legend">
          <span><i className="calendar-legend-open" /> Available</span>
          <span><i className="calendar-legend-full" /> Fully booked</span>
          <span><i className="calendar-legend-holiday" /> Holiday or closed</span>
          <span><i className="calendar-legend-unavailable" /> Unavailable weekday</span>
        </div>
        <input type="hidden" name="sessionId" value={selectedSlot?.session_id ?? ""} />
        {selectedDay && (
          <div className="selected-session-summary" role="status">
            <strong>Selected date: {new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeZone: "Asia/Kolkata" }).format(new Date(`${selectedDate}T00:00:00+05:30`))}</strong>
            <span>Centre hours: 10:00 AM–4:30 PM · Lunch: 1:00–2:00 PM · Daily capacity: {APPOINTMENT_DAILY_CAPACITY} · Booked: {selectedDay.booked_count} · Available: {selectedDay.available_slots}</span>
            <span>{selectedDay.available_slots} Slots Available.</span>
          </div>
        )}
        {selectedDate && selectedDay?.session_status === "open" && (
          <div className="field">
            <label htmlFor="appointmentSlot">Choose a 30-minute appointment window *</label>
            <select id="appointmentSlot" value={selectedSlotId} onChange={(event) => setSelectedSlotId(event.currentTarget.value)} required>
              <option value="">Select a time</option>
              {selectedDateSlots.map((slot) => {
                const isPast = selectedDate < today || (selectedDate === today && slot.session_time.slice(0, 5) <= currentTime);
                const available = !isPast && slot.session_status === "open" && slot.available_slots > 0;
                const end = slot.ends_at ?? getAppointmentSlotEnd(slot.session_time) ?? "";
                const state = available
                  ? `${slot.available_slots} of ${APPOINTMENT_SLOT_CAPACITY} places available`
                  : slot.session_status === "full" || slot.available_slots === 0 ? "Full" : "Unavailable";
                return (
                  <option key={slot.session_id} value={slot.session_id} disabled={!available}>
                    {formatTime(slot.session_time)}–{formatTime(end)} · {state}
                  </option>
                );
              })}
            </select>
            {selectedSlot && (
              <span className="field-hint">
                This window has {selectedSlot.available_slots} of {selectedSlot.total_capacity} places available.
              </span>
            )}
          </div>
        )}
        {loadingCalendar && <p className="field-hint" role="status">Loading appointment availability…</p>}
        {!loadingCalendar && configured && calendarDays.length === 0 && <p className="field-hint">No appointment dates are available for this month.</p>}
      </fieldset>

      <div className="field">
        <label htmlFor="aadhaarDocument">Aadhaar card copy (PDF) *</label>
        <input id="aadhaarDocument" name="aadhaarDocument" type="file" accept=".pdf,application/pdf" required />
        <span className="field-hint">Upload a PDF copy, up to 1 MB. This document is kept in private storage.</span>
      </div>

      <div className="field">
        <label htmlFor="documents">Supporting documents for address proof *</label>
        <input id="documents" name="documents" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" multiple required />
        <span className="field-hint">Upload 1–3 PDF, JPEG or PNG address-proof files, up to 1 MB each. Do not upload documents unrelated to this registration.</span>
      </div>

      <div className="checkbox-group">
        <label className="checkbox-field">
          <input type="checkbox" name="privacyConsent" required />
          <span>I have read the <a href="/privacy" target="_blank">privacy notice</a> and consent to processing my passport, Aadhaar, contact details, appointment and uploaded documents for this booking. *</span>
        </label>
        <label className="checkbox-field">
          <input type="checkbox" name="bookingTermsConsent" required />
          <span>I understand this request is subject to hospital confirmation and the published appointment terms. I will not submit another active booking for the same passport. *</span>
        </label>
      </div>

      {message && <p className={error ? "form-error" : "form-success"} role={error ? "alert" : "status"}>{message}</p>}
      {confirmation && (
        <div className="portal-warning booking-confirmation" role="status">
          <strong>Appointment confirmation</strong>
          <p>Registration number: {confirmation.registrationNumber}</p>
          <p>Appointment date: {new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeZone: "Asia/Kolkata" }).format(new Date(`${confirmation.appointmentDate}T00:00:00+05:30`))}</p>
          <p>Appointment window: {formatTime(confirmation.sessionTime)}–{formatTime(getAppointmentSlotEnd(confirmation.sessionTime) ?? confirmation.sessionTime)} (Asia/Kolkata)</p>
          <p>Sir C. V. Raman General Hospital, Indiranagar, Bengaluru.</p>
          <p>Bring your original passport and appointment confirmation. For children, bring previous vaccination details. Have breakfast before arriving, wear loose clothing with short sleeves, and follow the vaccination centre staff&apos;s instructions.</p>
        </div>
      )}
      <button className="button button-primary" type="submit" disabled={!configured || !bookingEnabled || busy || !selectedDay || selectedDay.session_status !== "open" || selectedDay.available_slots < 1 || !selectedSlot || selectedSlot.session_status !== "open" || selectedSlot.available_slots < 1}>
        {busy ? "Submitting securely…" : "Submit registration"}
      </button>
    </form>
  );
}

export function ManageBookingForm() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/vaccination/sessions")
      .then((response) => response.json())
      .then((data: { sessions?: Session[] }) => setSessions(data.sessions ?? []))
      .catch(() => setSessions([]));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const form = event.currentTarget;
    const formData = new FormData(form);
    const action = String(formData.get("action"));
    try {
      const response = await fetch("/api/vaccination/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: formData.get("token"),
          action,
          sessionId: formData.get("sessionId"),
        }),
      });
      const result = await response.json() as { error?: string; message?: string };
      if (!response.ok) throw new Error(result.error ?? "Booking update failed.");
      setMessage(result.message ?? "Booking updated.");
      setError(false);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "Booking update failed.");
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="portal-form" onSubmit={submit}>
      <div className="field">
        <label htmlFor="manageToken">Private booking management code</label>
        <input id="manageToken" name="token" autoComplete="off" required minLength={32} maxLength={128} />
      </div>
      <div className="field">
        <label htmlFor="manageAction">Action</label>
        <select id="manageAction" name="action" defaultValue="cancel">
          <option value="cancel">Cancel booking</option>
          <option value="reschedule">Reschedule appointment</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="newSession">New appointment (for rescheduling)</label>
        <select id="newSession" name="sessionId" defaultValue="">
          <option value="">Choose a session</option>
          {sessions.map((session) => (
            <option key={session.session_id} value={session.session_id}>{formatSession(session)}</option>
          ))}
        </select>
      </div>
      {message && <p className={error ? "form-error" : "form-success"} role={error ? "alert" : "status"}>{message}</p>}
      <button className="button button-primary" type="submit" disabled={busy}>
        {busy ? "Updating…" : "Update booking"}
      </button>
    </form>
  );
}

export function FeedbackForm({ configured }: { configured: boolean }) {
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await response.json() as { error?: string; message?: string };
      if (!response.ok) throw new Error(result.error ?? "Feedback could not be submitted.");
      setMessage(result.message ?? "Feedback received.");
      setIsError(false);
      form.reset();
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "Feedback could not be submitted.");
      setIsError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="portal-form" onSubmit={submit}>
      {!configured && <div className="portal-warning">Feedback storage is not configured in this local build yet.</div>}
      <div className="form-grid">
        <div className="field"><label htmlFor="feedbackName">Name (optional)</label><input id="feedbackName" name="name" maxLength={120} /></div>
        <div className="field"><label htmlFor="feedbackEmail">Email (optional)</label><input id="feedbackEmail" name="email" type="email" maxLength={254} /></div>
      </div>
      <div className="field">
        <label htmlFor="feedbackCategory">Feedback topic</label>
        <select id="feedbackCategory" name="category" defaultValue="website">
          <option value="website">Website</option><option value="accessibility">Accessibility</option>
          <option value="service">Service information</option><option value="other">Other</option>
        </select>
      </div>
      <div className="field"><label htmlFor="feedbackMessage">Message *</label><textarea id="feedbackMessage" name="message" required minLength={10} maxLength={2000} /></div>
      {message && <p className={isError ? "form-error" : "form-success"} role={isError ? "alert" : "status"}>{message}</p>}
      <button className="button button-primary" type="submit" disabled={!configured || busy}>{busy ? "Sending…" : "Send feedback"}</button>
    </form>
  );
}
