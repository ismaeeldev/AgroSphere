import { Resend } from "resend";

export const resend = new Resend(process.env.RESEND_API_KEY);

// Placeholder "from" address for all transactional email until Module 0.8's real domain
// verification is wired into a dedicated config — reset emails are the first real consumer.
export const FROM_ADDRESS = "AgroSphere <no-reply@agrosphere.com>";
