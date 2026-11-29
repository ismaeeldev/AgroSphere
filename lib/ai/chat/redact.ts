// F-2719: a farmer often types a phone number, an email or a national id into the chat. The text is minimised before it
// is embedded, sent to the model vendor or stored. Pure; never throws. Quantities (kg, litres, acres) are not touched:
// only e-mail addresses and runs of 9 or more digits (with spaces or dashes) are masked.
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const NUMBER_RE = /(?<![\d.])\+?\d(?:[ -]?\d){8,15}(?![\d.])/g;

export function redactPersonalDetails(text: string): string {
  return text.replace(EMAIL_RE, "[email removed]").replace(NUMBER_RE, "[number removed]");
}
