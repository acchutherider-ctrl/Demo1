export const APPOINTMENT_DAILY_CAPACITY = 40;
export const APPOINTMENT_SLOT_CAPACITY = 5;
export const APPOINTMENT_SLOT_DURATION_MINUTES = 30;
export const APPOINTMENT_SLOT_STARTS = [
  "10:00",
  "10:30",
  "11:00",
  "11:30",
  "12:00",
  "12:30",
  "14:00",
  "14:30",
  "15:00",
  "15:30",
  "16:00",
] as const;

export function getAppointmentSlotEnd(start: string): string | null {
  if (!/^\d{2}:\d{2}(?::00)?$/.test(start)) return null;
  const normalized = start.slice(0, 5);
  if (!APPOINTMENT_SLOT_STARTS.includes(normalized as typeof APPOINTMENT_SLOT_STARTS[number])) return null;
  const [hours, minutes] = normalized.split(":").map(Number);
  const end = hours * 60 + minutes + APPOINTMENT_SLOT_DURATION_MINUTES;
  return `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}:00`;
}

export function isAppointmentSlotStart(value: string): boolean {
  return APPOINTMENT_SLOT_STARTS.includes(value.slice(0, 5) as typeof APPOINTMENT_SLOT_STARTS[number]);
}
