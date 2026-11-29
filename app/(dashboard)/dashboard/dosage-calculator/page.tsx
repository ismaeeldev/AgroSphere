import { redirect } from "next/navigation";
import { guardDosagePage } from "@/lib/dosage/page-guard";
import { CROPS_PATH } from "@/lib/dosage/shared";

export default async function DosageCalculatorIndexPage() {
  await guardDosagePage();
  redirect(CROPS_PATH);
}

export const metadata = { title: "Dosage calculator | AgroSphere" };
