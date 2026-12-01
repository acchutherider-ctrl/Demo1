type ParseResult<T> =
  | { success: true; data: T }
  | { success: false; error: { issues: Array<{ message: string }> } };

function failure<T>(message: string): ParseResult<T> {
  return { success: false, error: { issues: [{ message }] } };
}

function emailIsValid(value: string): boolean {
  return value === "" || (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254);
}

export const bookingSchema = {
  safeParse(input: Record<string, unknown>): ParseResult<{
    fullName: string;
    email: string;
    phone: string;
    passportNumber: string;
    aadhaarNumber: string;
    sessionId: string;
  }> {
    const fullName = typeof input.fullName === "string" ? input.fullName.trim() : "";
    const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
    const phone = typeof input.phone === "string" ? input.phone.trim() : "";
    const passportNumber = typeof input.passportNumber === "string" ? input.passportNumber.trim() : "";
    const aadhaarNumber = typeof input.aadhaarNumber === "string" ? input.aadhaarNumber.replace(/[\s-]/g, "") : "";
    const sessionId = typeof input.sessionId === "string" ? input.sessionId : "";
    if (fullName.length < 2 || fullName.length > 120) return failure("Enter a name between 2 and 120 characters.");
    if (!emailIsValid(email)) return failure("Enter a valid email address.");
    if (phone.length < 7 || phone.length > 24) return failure("Enter a valid phone number.");
    if (passportNumber.length < 5 || passportNumber.length > 32) return failure("Enter a valid passport number.");
    if (!/^[2-9]\d{11}$/.test(aadhaarNumber)) return failure("Enter a valid 12-digit Aadhaar number.");
    if (!/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(sessionId)) return failure("Choose an available appointment.");
    if (input.privacyConsent !== true) return failure("Please acknowledge the privacy notice.");
    if (input.bookingTermsConsent !== true) return failure("Please acknowledge the booking terms.");
    return { success: true, data: { fullName, email, phone, passportNumber, aadhaarNumber, sessionId } };
  },
};

export const feedbackSchema = {
  safeParse(input: Record<string, unknown>): ParseResult<{
    name: string;
    email: string;
    category: "website" | "accessibility" | "service" | "other";
    message: string;
  }> {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
    const category = input.category;
    const message = typeof input.message === "string" ? input.message.trim() : "";
    if (name.length > 120) return failure("Name cannot exceed 120 characters.");
    if (!emailIsValid(email)) return failure("Enter a valid email address.");
    if (!["website", "accessibility", "service", "other"].includes(String(category))) return failure("Choose a feedback category.");
    if (message.length < 10 || message.length > 2000) return failure("Message must be between 10 and 2,000 characters.");
    return {
      success: true,
      data: { name, email, category: category as "website" | "accessibility" | "service" | "other", message },
    };
  },
};

export const manageBookingSchema = {
  safeParse(input: unknown): ParseResult<{
    token: string;
    action: "cancel" | "reschedule";
    sessionId?: string;
    reason?: string;
  }> {
    if (!input || typeof input !== "object") return failure("Enter valid booking details.");
    const record = input as Record<string, unknown>;
    const token = typeof record.token === "string" ? record.token.trim() : "";
    const action = record.action;
    const sessionId = typeof record.sessionId === "string" ? record.sessionId : undefined;
    const reason = typeof record.reason === "string" ? record.reason.trim() : undefined;
    if (token.length < 32 || token.length > 128) return failure("Enter your booking management code.");
    if (action !== "cancel" && action !== "reschedule") return failure("Choose an action.");
    if (action === "reschedule" && (!sessionId || !/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(sessionId))) {
      return failure("Choose an available appointment.");
    }
    if (reason && reason.length > 500) return failure("The note is too long.");
    return {
      success: true,
      data: { token, action, ...(sessionId ? { sessionId } : {}), ...(reason ? { reason } : {}) },
    };
  },
};
