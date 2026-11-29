import { z } from "zod";

// Customer message inbox (flow audit 16.2): pure, client-safe constants and schemas.
export const SUPPORT_INBOX_PATH = "/dashboard/support-inbox";
export const INBOX_LIST_LIMIT = 200;

const oneLine = (s: string) => s.split(String.fromCharCode(10)).join(" ").replace(new RegExp("[\r\n" + String.fromCharCode(0x2028, 0x2029) + "]+", "g"), " ").trim();

export const contactMessageSchema = z.object({
  name: z.string().transform(oneLine).pipe(z.string().min(1).max(100)),
  email: z.string().trim().email().max(200),
  subject: z.string().transform(oneLine).pipe(z.string().min(1).max(150)),
  body: z.string().trim().min(5).max(4000),
});

export const resolveSchema = z.object({ status: z.enum(["open", "resolved"]) }).strict();

export interface CustomerMessageDTO {
  id: string;
  name: string;
  email: string;
  subject: string;
  body: string;
  status: "open" | "resolved";
  createdAt: string;
  resolvedAt: string | null;
  fromCustomer: boolean;
}
