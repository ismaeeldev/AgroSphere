// F-2714: the model cites excerpts as "[1]", "[2]". The source list under the answer is not numbered, so the markers
// cannot be followed; they are removed from what the farmer sees (and read by screen readers). Pure; never throws.
/** F-2715: the answer points the farmer at a person (field officer or the company) for advice. */
export const ESCALATION_RE = /field officer|contact (the )?(company|store|business)/i;

export function stripCitationMarkers(text: string): string {
  return text.replace(/[ \t]*\[\d{1,2}\]/g, "");
}
